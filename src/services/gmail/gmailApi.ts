import {
  EmailAddress,
  EmailMessage,
  EmailThread,
  GmailFilter,
  GmailLabel,
} from '@/types/mail';
import {
  buildRfc2822RawEmail,
  decodeHtmlEntities,
  extractHeaders,
  parseAddressHeader,
  parseGmailPayload,
  RawGmailHeader,
  RawGmailPayloadPart,
} from './mimeUtils';

const BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const BATCH_URL = 'https://gmail.googleapis.com/batch/gmail/v1';
const RETRYABLE_SERVER_STATUS_CODES = new Set([500, 502, 503, 504]);
const MAX_RETRY_ATTEMPTS = 4;

export type GmailQuotaPriority = 'foreground' | 'background';

export interface GmailQuotaLimiterConfig {
  windowMs: number;
  maxUnitsPerWindow: number;
  backgroundReserveUnits: number;
  minBackgroundIntervalMs: number;
  minForegroundIntervalMs: number;
  nowFn: () => number;
  sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;
}

interface QuotaLedgerEntry {
  timestamp: number;
  units: number;
}

interface QuotaBucketState {
  ledger: QuotaLedgerEntry[];
  lastRequestAt: number | null;
  cooldownUntil: number;
  consecutiveRateLimits: number;
}

const METADATA_HEADERS = [
  'From',
  'To',
  'Cc',
  'Bcc',
  'Subject',
  'Date',
  'List-Unsubscribe',
  'Precedence',
  'Auto-Submitted',
  'X-Mailer',
  'Reply-To',
  'Message-ID',
  'In-Reply-To',
  'References',
];

export class GmailApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'GmailApiError';
    this.status = status;
    this.code = code;
  }
}

interface GmailLabelResource {
  id: string;
  name: string;
  type?: 'system' | 'user';
  labelListVisibility?: 'labelShow' | 'labelShowIfUnread' | 'labelHide';
  messageListVisibility?: 'show' | 'hide';
  color?: {
    backgroundColor: string;
    textColor: string;
  };
}

interface GmailMessageResource {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  sizeEstimate?: number;
  payload?: RawGmailPayloadPart & { headers?: RawGmailHeader[] };
}

interface GmailThreadResource {
  id: string;
  historyId?: string;
  messages?: GmailMessageResource[];
}

interface GmailFilterResource {
  id: string;
  criteria?: {
    from?: string;
    to?: string;
    subject?: string;
    query?: string;
    negatedQuery?: string;
    hasAttachment?: boolean;
    size?: number;
    sizeComparison?: 'larger' | 'smaller';
  };
  action?: {
    addLabelIds?: string[];
    removeLabelIds?: string[];
  };
}

export interface GmailHistoryMessageRef {
  id: string;
  threadId: string;
  labelIds?: string[];
}

export interface GmailHistoryRecord {
  id: string;
  messagesAdded?: Array<{ message: GmailHistoryMessageRef }>;
  messagesDeleted?: Array<{ message: GmailHistoryMessageRef }>;
  labelsAdded?: Array<{ message: GmailHistoryMessageRef; labelIds: string[] }>;
  labelsRemoved?: Array<{ message: GmailHistoryMessageRef; labelIds: string[] }>;
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(60_000, Math.round(seconds * 1000));
  }
  return null;
}

/** Classifies HTTP 429 and Gmail per-user quota 403 responses as rate-limit errors. */
export function isRateLimitError(
  status: number,
  message?: string,
  code?: string
): boolean {
  if (status === 429) return true;
  if (status === 403) {
    const combined = `${message ?? ''} ${code ?? ''}`;
    return /quota|rateLimitExceeded|userRateLimitExceeded|queries per minute/i.test(
      combined
    );
  }
  return false;
}

/**
 * Sliding-window per-user quota pacer that keeps Gmail API calls safely under
 * Google's 15,000 quota units/user/minute ceiling while reserving headroom for foreground actions.
 */
export class GmailQuotaLimiter {
  private windowMs: number;
  private maxUnitsPerWindow: number;
  private backgroundReserveUnits: number;
  private minBackgroundIntervalMs: number;
  private minForegroundIntervalMs: number;
  private nowFn: () => number;
  private sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;
  private buckets = new Map<string, QuotaBucketState>();

  constructor(config?: Partial<GmailQuotaLimiterConfig>) {
    this.windowMs = config?.windowMs ?? 60_000;
    this.maxUnitsPerWindow = config?.maxUnitsPerWindow ?? 9_000;
    this.backgroundReserveUnits = config?.backgroundReserveUnits ?? 2_500;
    this.minBackgroundIntervalMs = config?.minBackgroundIntervalMs ?? 1_250;
    this.minForegroundIntervalMs = config?.minForegroundIntervalMs ?? 100;
    this.nowFn = config?.nowFn ?? Date.now;
    this.sleepFn = config?.sleepFn ?? delayWithSignal;
  }

  configure(partial: Partial<GmailQuotaLimiterConfig>): void {
    if (partial.windowMs !== undefined) this.windowMs = partial.windowMs;
    if (partial.maxUnitsPerWindow !== undefined) {
      this.maxUnitsPerWindow = partial.maxUnitsPerWindow;
    }
    if (partial.backgroundReserveUnits !== undefined) {
      this.backgroundReserveUnits = partial.backgroundReserveUnits;
    }
    if (partial.minBackgroundIntervalMs !== undefined) {
      this.minBackgroundIntervalMs = partial.minBackgroundIntervalMs;
    }
    if (partial.minForegroundIntervalMs !== undefined) {
      this.minForegroundIntervalMs = partial.minForegroundIntervalMs;
    }
    if (partial.nowFn !== undefined) this.nowFn = partial.nowFn;
    if (partial.sleepFn !== undefined) this.sleepFn = partial.sleepFn;
  }

  reset(): void {
    this.buckets.clear();
  }

  private getBucket(key: string): QuotaBucketState {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        ledger: [],
        lastRequestAt: null,
        cooldownUntil: 0,
        consecutiveRateLimits: 0,
      };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  private prune(bucket: QuotaBucketState, now: number): void {
    while (
      bucket.ledger.length > 0 &&
      now - bucket.ledger[0].timestamp >= this.windowMs
    ) {
      bucket.ledger.shift();
    }
  }

  getUsedUnits(quotaKey: string): number {
    const bucket = this.buckets.get(quotaKey);
    if (!bucket) return 0;
    this.prune(bucket, this.nowFn());
    return bucket.ledger.reduce((sum, entry) => sum + entry.units, 0);
  }

  recordRateLimit(quotaKey: string, retryAfterMs?: number | null): number {
    const bucket = this.getBucket(quotaKey);
    const now = this.nowFn();
    bucket.consecutiveRateLimits += 1;
    const exp = Math.min(bucket.consecutiveRateLimits - 1, 2);
    const cooldownMs =
      retryAfterMs !== undefined && retryAfterMs !== null
        ? retryAfterMs
        : Math.min(60_000, 15_000 * 2 ** exp);
    bucket.cooldownUntil = Math.max(bucket.cooldownUntil, now + cooldownMs);
    return cooldownMs;
  }

  recordSuccess(quotaKey: string): void {
    const bucket = this.buckets.get(quotaKey);
    if (bucket) {
      bucket.consecutiveRateLimits = 0;
    }
  }

  async acquire(
    quotaKey: string,
    units: number,
    priority: GmailQuotaPriority = 'foreground',
    signal?: AbortSignal
  ): Promise<void> {
    const bucket = this.getBucket(quotaKey);
    const effectiveBudget =
      priority === 'background'
        ? Math.max(200, this.maxUnitsPerWindow - this.backgroundReserveUnits)
        : this.maxUnitsPerWindow;
    const minInterval =
      priority === 'background'
        ? this.minBackgroundIntervalMs
        : this.minForegroundIntervalMs;

    while (true) {
      if (signal?.aborted) {
        throw createAbortError();
      }
      const now = this.nowFn();
      this.prune(bucket, now);

      let waitMs = 0;

      if (bucket.cooldownUntil > now) {
        waitMs = Math.max(waitMs, bucket.cooldownUntil - now);
      }

      if (bucket.lastRequestAt !== null && minInterval > 0) {
        const elapsed = now - bucket.lastRequestAt;
        if (elapsed < minInterval) {
          waitMs = Math.max(waitMs, minInterval - elapsed);
        }
      }

      const usedUnits = bucket.ledger.reduce((sum, entry) => sum + entry.units, 0);
      if (bucket.ledger.length > 0 && usedUnits + units > effectiveBudget) {
        const expiryWait =
          bucket.ledger[0].timestamp + this.windowMs - now + 25;
        waitMs = Math.max(waitMs, expiryWait);
      }

      if (waitMs <= 0) {
        bucket.ledger.push({ timestamp: now, units });
        bucket.lastRequestAt = now;
        return;
      }

      await this.sleepFn(waitMs, signal);
    }
  }
}

export const gmailQuotaLimiter = new GmailQuotaLimiter();

export function configureGmailQuotaLimiter(
  partial: Partial<GmailQuotaLimiterConfig>
): void {
  gmailQuotaLimiter.configure(partial);
}

export function resetGmailQuotaLimiter(): void {
  gmailQuotaLimiter.configure({
    windowMs: 60_000,
    maxUnitsPerWindow: 9_000,
    backgroundReserveUnits: 2_500,
    minBackgroundIntervalMs: 1_250,
    minForegroundIntervalMs: 100,
    nowFn: Date.now,
    sleepFn: delayWithSignal,
  });
  gmailQuotaLimiter.reset();
}

interface GmailQuotaOptions {
  key?: string;
  units?: number;
  priority?: GmailQuotaPriority;
}

function resolveQuotaKey(accessToken: string, explicitKey?: string): string {
  return explicitKey || `tok_${accessToken.slice(-12)}`;
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit,
  quota?: GmailQuotaOptions
): Promise<T> {
  const quotaKey = resolveQuotaKey(accessToken, quota?.key);
  const units = quota?.units ?? 5;
  const priority = quota?.priority ?? 'foreground';

  for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    if (init?.signal?.aborted) {
      throw createAbortError();
    }

    await gmailQuotaLimiter.acquire(
      quotaKey,
      units,
      priority,
      init?.signal ?? undefined
    );

    const res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });

    if (res.ok) {
      gmailQuotaLimiter.recordSuccess(quotaKey);
      if (res.status === 204) {
        return {} as T;
      }
      return (await res.json()) as T;
    }

    let message = `Gmail API HTTP ${res.status}`;
    let code: string | undefined;
    try {
      const errBody = await res.json();
      message = errBody?.error?.message || message;
      code = errBody?.error?.status;
    } catch {
      // keep HTTP message
    }

    const rateLimited = isRateLimitError(res.status, message, code);
    const retryable =
      rateLimited || RETRYABLE_SERVER_STATUS_CODES.has(res.status);

    if (rateLimited) {
      const retryAfterMs = parseRetryAfterMs(
        res.headers?.get?.('Retry-After') ?? null
      );
      gmailQuotaLimiter.recordRateLimit(quotaKey, retryAfterMs);
      if (priority === 'background') {
        throw new GmailApiError(message, 429, code);
      }
      if (attempt < MAX_RETRY_ATTEMPTS) {
        continue;
      }
    } else if (
      RETRYABLE_SERVER_STATUS_CODES.has(res.status) &&
      attempt < MAX_RETRY_ATTEMPTS
    ) {
      const retryAfterMs = parseRetryAfterMs(
        res.headers?.get?.('Retry-After') ?? null
      );
      const backoffMs =
        retryAfterMs ??
        Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
      await delayWithSignal(backoffMs, init?.signal ?? undefined);
      continue;
    }

    throw new GmailApiError(message, rateLimited ? 429 : res.status, code);
  }

  throw new GmailApiError('Gmail API retry limit exceeded', 503);
}

export function mapGmailLabelResource(
  res: GmailLabelResource,
  accountId: string
): GmailLabel {
  return {
    id: res.id,
    accountId,
    name: res.name,
    type: res.type === 'system' ? 'system' : 'user',
    color: res.color,
    labelListVisibility: res.labelListVisibility,
    messageListVisibility: res.messageListVisibility,
  };
}

export function mapGmailMessageResource(
  res: GmailMessageResource,
  accountId: string,
  bodyLoaded = true
): EmailMessage {
  const labelIds = res.labelIds ?? [];
  const { rawMap, emailHeaders } = extractHeaders(res.payload?.headers ?? []);
  const parsed = bodyLoaded
    ? parseGmailPayload(res.payload)
    : { bodyText: '', bodyHtml: undefined, attachments: [] };

  const decodedSnippet = decodeHtmlEntities(res.snippet ?? '');
  const bodyText = bodyLoaded
    ? parsed.bodyText || decodedSnippet
    : decodedSnippet;

  const from = parseAddressHeader(rawMap['from'])[0] ?? {
    name: 'Unknown',
    email: 'unknown@example.com',
  };
  const to = parseAddressHeader(rawMap['to']);
  const cc = parseAddressHeader(rawMap['cc']);
  const bcc = parseAddressHeader(rawMap['bcc']);
  const subject = rawMap['subject'] || '(No subject)';
  const date = res.internalDate ? Number(res.internalDate) : Date.now();

  return {
    id: res.id,
    threadId: res.threadId,
    accountId,
    from,
    to,
    cc,
    bcc,
    subject,
    snippet: decodedSnippet || bodyText.slice(0, 140),
    bodyText,
    bodyHtml: parsed.bodyHtml,
    date,
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    isImportant: labelIds.includes('IMPORTANT'),
    isDraft: labelIds.includes('DRAFT'),
    isSent: labelIds.includes('SENT'),
    bodyLoaded,
    attachments: parsed.attachments,
    headers: emailHeaders,
    sizeBytes: res.sizeEstimate ?? bodyText.length,
  };
}

export function mapGmailThreadResource(
  res: GmailThreadResource,
  accountId: string,
  bodyLoaded = true
): { thread: EmailThread; messages: EmailMessage[] } {
  const allMessages = (res.messages ?? [])
    .map((m) => mapGmailMessageResource(m, accountId, bodyLoaded))
    .sort((a, b) => a.date - b.date);

  // Exclude trashed/spam messages from thread aggregates if active messages exist,
  // so a single trashed draft cannot poison a live INBOX thread.
  const activeMessages = allMessages.filter(
    (m) => !m.labelIds.includes('TRASH') && !m.labelIds.includes('SPAM')
  );
  const sourceMessages =
    activeMessages.length > 0 ? activeMessages : allMessages;

  const labelSet = new Set<string>();
  const participantMap = new Map<string, EmailAddress>();
  let isUnread = false;
  let isStarred = false;
  let isImportant = false;
  let hasAttachments = false;

  for (const m of sourceMessages) {
    for (const l of m.labelIds) {
      if (!l.startsWith('CATEGORY_')) {
        labelSet.add(l);
      }
    }
    participantMap.set(m.from.email.toLowerCase(), m.from);
    if (m.isUnread) isUnread = true;
    if (m.isStarred) isStarred = true;
    if (m.isImportant) isImportant = true;
    if (m.attachments.length > 0) hasAttachments = true;
  }

  // Only inherit CATEGORY_* from INBOX messages when present so an archived message's
  // category doesn't hide an INBOX + CATEGORY_PERSONAL thread out of Primary.
  const inboxSource =
    activeMessages.length > 0
      ? activeMessages.filter((m) => m.labelIds.includes('INBOX'))
      : [];
  const categoryMessages =
    inboxSource.length > 0 ? inboxSource : sourceMessages;
  for (const m of categoryMessages) {
    for (const l of m.labelIds) {
      if (l.startsWith('CATEGORY_')) {
        labelSet.add(l);
      }
    }
  }

  const latest = sourceMessages[sourceMessages.length - 1];
  const thread: EmailThread = {
    id: res.id,
    accountId,
    historyId: res.historyId,
    subject: sourceMessages[0]?.subject ?? '(No subject)',
    snippet: latest?.snippet ?? '',
    lastMessageDate: latest?.date ?? Date.now(),
    messageIds: sourceMessages.map((m) => m.id),
    participants: Array.from(participantMap.values()),
    labelIds: Array.from(labelSet),
    isUnread,
    isStarred,
    isImportant,
    isMuted: false,
    hasAttachments,
    magicCues: [],
    messageCount: sourceMessages.length,
  };

  return { thread, messages: sourceMessages };
}

export function mapGmailFilterResource(
  res: GmailFilterResource,
  accountId: string
): GmailFilter {
  const addIds = res.action?.addLabelIds ?? [];
  const removeIds = res.action?.removeLabelIds ?? [];
  return {
    id: res.id,
    accountId,
    enabled: true,
    criteria: {
      from: res.criteria?.from,
      to: res.criteria?.to,
      subject: res.criteria?.subject,
      query: res.criteria?.query,
      negatedQuery: res.criteria?.negatedQuery,
      hasAttachment: res.criteria?.hasAttachment,
      size: res.criteria?.size,
      sizeComparison: res.criteria?.sizeComparison,
    },
    action: {
      addLabelIds: addIds,
      removeLabelIds: removeIds,
      skipInbox: removeIds.includes('INBOX'),
      markAsRead: removeIds.includes('UNREAD'),
      star: addIds.includes('STARRED'),
      markImportant: addIds.includes('IMPORTANT'),
      neverSpam: removeIds.includes('SPAM'),
      deleteIt: addIds.includes('TRASH'),
    },
    createdAt: Date.now(),
  };
}

export interface BatchThreadRequestItem {
  id: string;
  format: 'full' | 'metadata';
}

export interface ParsedBatchPart {
  index: number;
  status: number;
  headers: Record<string, string>;
  body: string;
}

function buildThreadRequestPath(
  threadId: string,
  format: 'full' | 'metadata'
): string {
  const search = new URLSearchParams({ format });
  if (format === 'metadata') {
    for (const h of METADATA_HEADERS) {
      search.append('metadataHeaders', h);
    }
  }
  return `/threads/${encodeURIComponent(threadId)}?${search.toString()}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Builds an RFC 2046 multipart/mixed payload for Gmail's `/batch/gmail/v1` endpoint. */
export function buildMultipartBatchBody(
  requests: BatchThreadRequestItem[],
  boundary: string
): string {
  const parts = requests.map((req, idx) => {
    const path = buildThreadRequestPath(req.id, req.format);
    return [
      `--${boundary}`,
      'Content-Type: application/http',
      `Content-ID: <item_${idx}>`,
      '',
      `GET /gmail/v1/users/me${path} HTTP/1.1`,
      'Accept: application/json',
      '',
    ].join('\r\n');
  });
  return `${parts.join('\r\n')}\r\n--${boundary}--\r\n`;
}

/** Parses a Gmail `/batch/gmail/v1` multipart/mixed response into per-item HTTP parts. */
export function parseMultipartBatchResponse(
  rawBody: string,
  contentTypeHeader: string
): ParsedBatchPart[] {
  const boundaryMatch = contentTypeHeader.match(
    /boundary=(?:"([^"]+)"|([^;\s]+))/i
  );
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary) return [];

  const normalized = rawBody.replace(/\r\n/g, '\n');
  const splitRe = new RegExp(
    `(?:^|\\n)--${escapeRegExp(boundary)}(?:--)?(?:\\n|$)`
  );
  const rawSections = normalized.split(splitRe);
  const results: ParsedBatchPart[] = [];
  let sequentialIdx = 0;

  for (const rawSection of rawSections) {
    const section = rawSection.trim();
    if (!section) continue;

    const outerSplitIdx = section.indexOf('\n\n');
    if (outerSplitIdx === -1) continue;

    const outerHeadersRaw = section.slice(0, outerSplitIdx);
    const innerPayload = section.slice(outerSplitIdx + 2).trimStart();

    let partIndex = sequentialIdx;
    const cidMatch = outerHeadersRaw.match(
      /Content-ID:\s*<?(?:response-)?item_(\d+)>?/i
    );
    if (cidMatch) {
      partIndex = Number(cidMatch[1]);
    }
    sequentialIdx += 1;

    const innerSplitIdx = innerPayload.indexOf('\n\n');
    const innerHeaderBlock =
      innerSplitIdx === -1
        ? innerPayload
        : innerPayload.slice(0, innerSplitIdx);
    const innerBody =
      innerSplitIdx === -1 ? '' : innerPayload.slice(innerSplitIdx + 2).trim();

    const headerLines = innerHeaderBlock.split('\n');
    const statusLine = headerLines[0] ?? '';
    const statusMatch = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/i);
    if (!statusMatch) continue;
    const status = Number(statusMatch[1]);

    const headers: Record<string, string> = {};
    for (let i = 1; i < headerLines.length; i++) {
      const colonIdx = headerLines[i].indexOf(':');
      if (colonIdx <= 0) continue;
      const k = headerLines[i].slice(0, colonIdx).trim().toLowerCase();
      const v = headerLines[i].slice(colonIdx + 1).trim();
      headers[k] = v;
    }

    results.push({ index: partIndex, status, headers, body: innerBody });
  }

  return results;
}

export const gmailApi = {
  async getProfile(
    accessToken: string,
    signal?: AbortSignal,
    options?: { accountId?: string; priority?: GmailQuotaPriority }
  ): Promise<{
    emailAddress: string;
    messagesTotal: number;
    threadsTotal: number;
    historyId: string;
  }> {
    return gmailFetch(
      accessToken,
      '/profile',
      signal ? { signal } : undefined,
      {
        key: options?.accountId,
        units: 1,
        priority: options?.priority ?? 'foreground',
      }
    );
  },

  async listLabels(
    accessToken: string,
    accountId: string,
    signal?: AbortSignal,
    options?: { priority?: GmailQuotaPriority }
  ): Promise<GmailLabel[]> {
    const res = await gmailFetch<{ labels?: GmailLabelResource[] }>(
      accessToken,
      '/labels',
      signal ? { signal } : undefined,
      {
        key: accountId,
        units: 1,
        priority: options?.priority ?? 'foreground',
      }
    );
    return (res.labels ?? []).map((l) => mapGmailLabelResource(l, accountId));
  },

  async createLabel(
    accessToken: string,
    accountId: string,
    label: Pick<
      GmailLabel,
      'name' | 'color' | 'labelListVisibility' | 'messageListVisibility'
    >
  ): Promise<GmailLabel> {
    const res = await gmailFetch<GmailLabelResource>(
      accessToken,
      '/labels',
      {
        method: 'POST',
        body: JSON.stringify({
          name: label.name,
          labelListVisibility: label.labelListVisibility ?? 'labelShow',
          messageListVisibility: label.messageListVisibility ?? 'show',
          ...(label.color ? { color: label.color } : {}),
        }),
      },
      { key: accountId, units: 5, priority: 'foreground' }
    );
    return mapGmailLabelResource(res, accountId);
  },

  async updateLabel(
    accessToken: string,
    accountId: string,
    labelId: string,
    updates: Partial<
      Pick<
        GmailLabel,
        'name' | 'color' | 'labelListVisibility' | 'messageListVisibility'
      >
    >
  ): Promise<GmailLabel> {
    const res = await gmailFetch<GmailLabelResource>(
      accessToken,
      `/labels/${encodeURIComponent(labelId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      },
      { key: accountId, units: 5, priority: 'foreground' }
    );
    return mapGmailLabelResource(res, accountId);
  },

  async deleteLabel(accessToken: string, labelId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/labels/${encodeURIComponent(labelId)}`,
      { method: 'DELETE' },
      { units: 5, priority: 'foreground' }
    );
  },

  async listThreads(
    accessToken: string,
    params?: {
      q?: string;
      labelIds?: string[];
      maxResults?: number;
      pageToken?: string;
      includeSpamTrash?: boolean;
      signal?: AbortSignal;
      accountId?: string;
      priority?: GmailQuotaPriority;
    }
  ): Promise<{
    threads: Array<{ id: string; historyId?: string }>;
    nextPageToken?: string;
  }> {
    const search = new URLSearchParams();
    if (params?.q) search.set('q', params.q);
    if (params?.maxResults) search.set('maxResults', String(params.maxResults));
    if (params?.pageToken) search.set('pageToken', params.pageToken);
    if (params?.includeSpamTrash) search.set('includeSpamTrash', 'true');
    if (params?.labelIds) {
      for (const lid of params.labelIds) search.append('labelIds', lid);
    }
    const qs = search.toString();
    const res = await gmailFetch<{
      threads?: Array<{ id: string; historyId?: string }>;
      nextPageToken?: string;
    }>(
      accessToken,
      `/threads${qs ? `?${qs}` : ''}`,
      params?.signal ? { signal: params.signal } : undefined,
      {
        key: params?.accountId,
        units: 5,
        priority: params?.priority ?? 'foreground',
      }
    );
    return {
      threads: res.threads ?? [],
      nextPageToken: res.nextPageToken,
    };
  },

  async getThread(
    accessToken: string,
    accountId: string,
    threadId: string,
    format: 'full' | 'metadata' = 'full',
    signal?: AbortSignal,
    priority: GmailQuotaPriority = 'foreground'
  ): Promise<{ thread: EmailThread; messages: EmailMessage[] }> {
    const res = await gmailFetch<GmailThreadResource>(
      accessToken,
      buildThreadRequestPath(threadId, format),
      signal ? { signal } : undefined,
      { key: accountId, units: 10, priority }
    );
    return mapGmailThreadResource(res, accountId, format === 'full');
  },

  async batchGetThreads(
    accessToken: string,
    accountId: string,
    requests: BatchThreadRequestItem[],
    options?: { signal?: AbortSignal; priority?: GmailQuotaPriority }
  ): Promise<{
    fetched: Array<{ thread: EmailThread; messages: EmailMessage[] }>;
    deletedIds: string[];
    rateLimited: boolean;
  }> {
    if (requests.length === 0) {
      return { fetched: [], deletedIds: [], rateLimited: false };
    }

    const signal = options?.signal;
    const priority = options?.priority ?? 'foreground';
    const fetched: Array<{ thread: EmailThread; messages: EmailMessage[] }> = [];
    const deletedIds: string[] = [];
    let rateLimited = false;

    const fetchSequentially = async (items: BatchThreadRequestItem[]) => {
      for (const req of items) {
        if (signal?.aborted) {
          throw createAbortError();
        }
        try {
          const res = await this.getThread(
            accessToken,
            accountId,
            req.id,
            req.format,
            signal,
            priority
          );
          fetched.push(res);
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            throw err;
          }
          if (err instanceof GmailApiError && err.status === 404) {
            deletedIds.push(req.id);
          } else if (err instanceof GmailApiError && err.status === 401) {
            throw err;
          } else if (
            err instanceof GmailApiError &&
            isRateLimitError(err.status, err.message, err.code)
          ) {
            rateLimited = true;
            if (priority === 'background') {
              break;
            }
          }
        }
      }
    };

    if (requests.length === 1) {
      await fetchSequentially(requests);
      return { fetched, deletedIds, rateLimited };
    }

    let pending = [...requests];
    for (let round = 0; round <= 2 && pending.length > 0; round++) {
      const chunkSize = round === 0 ? 25 : 10;
      const nextPending: BatchThreadRequestItem[] = [];
      let roundSawRateLimit = false;

      for (let start = 0; start < pending.length; start += chunkSize) {
        if (signal?.aborted) {
          throw createAbortError();
        }
        const chunk = pending.slice(start, start + chunkSize);
        if (chunk.length === 1) {
          await fetchSequentially(chunk);
          if (rateLimited && priority === 'background') {
            return { fetched, deletedIds, rateLimited: true };
          }
          continue;
        }

        await gmailQuotaLimiter.acquire(
          accountId,
          chunk.length * 10,
          priority,
          signal
        );

        const boundary = `cleanmail_batch_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 8)}`;

        const res = await fetch(BATCH_URL, {
          method: 'POST',
          signal,
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': `multipart/mixed; boundary=${boundary}`,
          },
          body: buildMultipartBatchBody(chunk, boundary),
        });

        if (res.status === 401) {
          throw new GmailApiError('Unauthorized', 401);
        }

        const contentType = res.headers?.get?.('content-type') ?? '';
        if (
          res.status === 404 ||
          (res.ok && !/multipart\/mixed/i.test(contentType))
        ) {
          await fetchSequentially(chunk);
          if (rateLimited && priority === 'background') {
            return { fetched, deletedIds, rateLimited: true };
          }
          continue;
        }

        if (!res.ok) {
          let message = `Gmail Batch HTTP ${res.status}`;
          let code: string | undefined;
          try {
            const errJson = await res.json();
            message = errJson?.error?.message || message;
            code = errJson?.error?.status;
          } catch {
            // keep default message
          }
          if (isRateLimitError(res.status, message, code)) {
            const retryAfterMs = parseRetryAfterMs(
              res.headers?.get?.('Retry-After') ?? null
            );
            gmailQuotaLimiter.recordRateLimit(accountId, retryAfterMs);
            roundSawRateLimit = true;
            rateLimited = true;
            if (priority === 'background') {
              return { fetched, deletedIds, rateLimited: true };
            }
            nextPending.push(...chunk);
            continue;
          }
          if (RETRYABLE_SERVER_STATUS_CODES.has(res.status)) {
            nextPending.push(...chunk);
            continue;
          }
          throw new GmailApiError(message, res.status, code);
        }

        const rawText = await res.text();
        const parts = parseMultipartBatchResponse(rawText, contentType);
        if (parts.length === 0) {
          await fetchSequentially(chunk);
          continue;
        }

        let partSawRateLimit = false;
        let maxRetryAfterMs: number | null = null;

        for (const part of parts) {
          const req = chunk[part.index];
          if (!req) continue;

          if (part.status === 401) {
            throw new GmailApiError('Unauthorized', 401);
          }

          if (part.status >= 200 && part.status < 300) {
            try {
              const threadJson = JSON.parse(part.body) as GmailThreadResource;
              fetched.push(
                mapGmailThreadResource(
                  threadJson,
                  accountId,
                  req.format === 'full'
                )
              );
            } catch {
              // ignore malformed JSON part
            }
            continue;
          }

          if (part.status === 404) {
            deletedIds.push(req.id);
            continue;
          }

          let partMsg: string | undefined;
          let partCode: string | undefined;
          try {
            const errJson = JSON.parse(part.body);
            partMsg = errJson?.error?.message;
            partCode = errJson?.error?.status;
          } catch {
            // ignore non-JSON part error
          }

          if (isRateLimitError(part.status, partMsg, partCode)) {
            partSawRateLimit = true;
            const retryMs = parseRetryAfterMs(part.headers['retry-after'] ?? null);
            if (retryMs !== null) {
              maxRetryAfterMs =
                maxRetryAfterMs === null
                  ? retryMs
                  : Math.max(maxRetryAfterMs, retryMs);
            }
            nextPending.push(req);
          } else if (RETRYABLE_SERVER_STATUS_CODES.has(part.status)) {
            nextPending.push(req);
          }
        }

        if (partSawRateLimit) {
          gmailQuotaLimiter.recordRateLimit(accountId, maxRetryAfterMs);
          roundSawRateLimit = true;
          rateLimited = true;
          if (priority === 'background') {
            return { fetched, deletedIds, rateLimited: true };
          }
        } else if (nextPending.length === 0) {
          gmailQuotaLimiter.recordSuccess(accountId);
        }
      }

      pending = nextPending;
      if (pending.length > 0 && !roundSawRateLimit && round < 2) {
        await delayWithSignal(400 * (round + 1), signal);
      }
    }

    if (pending.length === 0) {
      rateLimited = false;
    }

    return { fetched, deletedIds, rateLimited };
  },

  async modifyThread(
    accessToken: string,
    threadId: string,
    addLabelIds: string[],
    removeLabelIds: string[]
  ): Promise<void> {
    await gmailFetch(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}/modify`,
      {
        method: 'POST',
        body: JSON.stringify({ addLabelIds, removeLabelIds }),
      },
      { units: 10, priority: 'foreground' }
    );
  },

  async trashThread(accessToken: string, threadId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}/trash`,
      { method: 'POST' },
      { units: 10, priority: 'foreground' }
    );
  },

  async untrashThread(accessToken: string, threadId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}/untrash`,
      { method: 'POST' },
      { units: 10, priority: 'foreground' }
    );
  },

  async deleteThread(accessToken: string, threadId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}`,
      { method: 'DELETE' },
      { units: 10, priority: 'foreground' }
    );
  },

  async sendMessage(
    accessToken: string,
    params: {
      from: EmailAddress;
      to: EmailAddress[];
      cc?: EmailAddress[];
      bcc?: EmailAddress[];
      subject: string;
      bodyText: string;
      threadId?: string;
      inReplyTo?: string;
      references?: string;
    }
  ): Promise<{ id: string; threadId: string }> {
    const raw = buildRfc2822RawEmail(params);
    return gmailFetch(
      accessToken,
      '/messages/send',
      {
        method: 'POST',
        body: JSON.stringify({
          raw,
          ...(params.threadId ? { threadId: params.threadId } : {}),
        }),
      },
      { units: 100, priority: 'foreground' }
    );
  },

  async listDrafts(accessToken: string): Promise<Array<{ id: string }>> {
    const res = await gmailFetch<{ drafts?: Array<{ id: string }> }>(
      accessToken,
      '/drafts',
      undefined,
      { units: 5, priority: 'foreground' }
    );
    return res.drafts ?? [];
  },

  async createDraft(
    accessToken: string,
    params: {
      from: EmailAddress;
      to: EmailAddress[];
      cc?: EmailAddress[];
      bcc?: EmailAddress[];
      subject: string;
      bodyText: string;
      threadId?: string;
    }
  ): Promise<{ id: string }> {
    const raw = buildRfc2822RawEmail(params);
    return gmailFetch(
      accessToken,
      '/drafts',
      {
        method: 'POST',
        body: JSON.stringify({
          message: {
            raw,
            ...(params.threadId ? { threadId: params.threadId } : {}),
          },
        }),
      },
      { units: 10, priority: 'foreground' }
    );
  },

  async updateDraft(
    accessToken: string,
    draftId: string,
    params: {
      from: EmailAddress;
      to: EmailAddress[];
      cc?: EmailAddress[];
      bcc?: EmailAddress[];
      subject: string;
      bodyText: string;
      threadId?: string;
    }
  ): Promise<{ id: string }> {
    const raw = buildRfc2822RawEmail(params);
    return gmailFetch(
      accessToken,
      `/drafts/${encodeURIComponent(draftId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          message: {
            raw,
            ...(params.threadId ? { threadId: params.threadId } : {}),
          },
        }),
      },
      { units: 10, priority: 'foreground' }
    );
  },

  async sendDraft(
    accessToken: string,
    draftId: string
  ): Promise<{ id: string; threadId: string }> {
    return gmailFetch(
      accessToken,
      '/drafts/send',
      {
        method: 'POST',
        body: JSON.stringify({ id: draftId }),
      },
      { units: 100, priority: 'foreground' }
    );
  },

  async deleteDraft(accessToken: string, draftId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/drafts/${encodeURIComponent(draftId)}`,
      { method: 'DELETE' },
      { units: 10, priority: 'foreground' }
    );
  },

  async listFilters(
    accessToken: string,
    accountId: string,
    signal?: AbortSignal,
    options?: { priority?: GmailQuotaPriority }
  ): Promise<GmailFilter[]> {
    const res = await gmailFetch<{ filter?: GmailFilterResource[] }>(
      accessToken,
      '/settings/filters',
      signal ? { signal } : undefined,
      {
        key: accountId,
        units: 1,
        priority: options?.priority ?? 'foreground',
      }
    );
    return (res.filter ?? []).map((f) => mapGmailFilterResource(f, accountId));
  },

  async createFilter(
    accessToken: string,
    accountId: string,
    filter: Pick<GmailFilter, 'criteria' | 'action'>
  ): Promise<GmailFilter> {
    const addLabelIds = [...(filter.action.addLabelIds ?? [])];
    const removeLabelIds = [...(filter.action.removeLabelIds ?? [])];
    if (filter.action.skipInbox && !removeLabelIds.includes('INBOX')) {
      removeLabelIds.push('INBOX');
    }
    if (filter.action.markAsRead && !removeLabelIds.includes('UNREAD')) {
      removeLabelIds.push('UNREAD');
    }
    if (filter.action.star && !addLabelIds.includes('STARRED')) {
      addLabelIds.push('STARRED');
    }
    if (filter.action.markImportant && !addLabelIds.includes('IMPORTANT')) {
      addLabelIds.push('IMPORTANT');
    }
    if (filter.action.neverSpam && !removeLabelIds.includes('SPAM')) {
      removeLabelIds.push('SPAM');
    }
    if (filter.action.deleteIt && !addLabelIds.includes('TRASH')) {
      addLabelIds.push('TRASH');
    }

    const res = await gmailFetch<GmailFilterResource>(
      accessToken,
      '/settings/filters',
      {
        method: 'POST',
        body: JSON.stringify({
          criteria: filter.criteria,
          action: { addLabelIds, removeLabelIds },
        }),
      },
      { key: accountId, units: 5, priority: 'foreground' }
    );
    return mapGmailFilterResource(res, accountId);
  },

  async deleteFilter(accessToken: string, filterId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/settings/filters/${encodeURIComponent(filterId)}`,
      { method: 'DELETE' },
      { units: 5, priority: 'foreground' }
    );
  },

  async listHistory(
    accessToken: string,
    startHistoryId: string,
    params?: {
      pageToken?: string;
      signal?: AbortSignal;
      accountId?: string;
      priority?: GmailQuotaPriority;
    }
  ): Promise<{
    history: GmailHistoryRecord[];
    historyId?: string;
    nextPageToken?: string;
  }> {
    const search = new URLSearchParams({
      startHistoryId,
    });
    if (params?.pageToken) {
      search.set('pageToken', params.pageToken);
    }
    const res = await gmailFetch<{
      history?: GmailHistoryRecord[];
      historyId?: string;
      nextPageToken?: string;
    }>(
      accessToken,
      `/history?${search.toString()}`,
      params?.signal ? { signal: params.signal } : undefined,
      {
        key: params?.accountId,
        units: 2,
        priority: params?.priority ?? 'foreground',
      }
    );
    return {
      history: res.history ?? [],
      historyId: res.historyId,
      nextPageToken: res.nextPageToken,
    };
  },
};
