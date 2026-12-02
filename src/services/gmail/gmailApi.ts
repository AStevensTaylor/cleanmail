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
const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_ATTEMPTS = 4;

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
    return Math.min(30_000, Math.round(seconds * 1000));
  }
  return null;
}

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    if (init?.signal?.aborted) {
      throw createAbortError();
    }

    const res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });

    if (res.ok) {
      if (res.status === 204) {
        return {} as T;
      }
      return (await res.json()) as T;
    }

    if (
      RETRYABLE_STATUS_CODES.has(res.status) &&
      attempt < MAX_RETRY_ATTEMPTS
    ) {
      const retryAfterMs = parseRetryAfterMs(res.headers?.get?.('Retry-After') ?? null);
      const backoffMs =
        retryAfterMs ??
        Math.min(8000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250);
      await delayWithSignal(backoffMs, init?.signal ?? undefined);
      continue;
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
    throw new GmailApiError(message, res.status, code);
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

export const gmailApi = {
  async getProfile(
    accessToken: string,
    signal?: AbortSignal
  ): Promise<{
    emailAddress: string;
    messagesTotal: number;
    threadsTotal: number;
    historyId: string;
  }> {
    return gmailFetch(accessToken, '/profile', signal ? { signal } : undefined);
  },

  async listLabels(
    accessToken: string,
    accountId: string,
    signal?: AbortSignal
  ): Promise<GmailLabel[]> {
    const res = await gmailFetch<{ labels?: GmailLabelResource[] }>(
      accessToken,
      '/labels',
      signal ? { signal } : undefined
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
    const res = await gmailFetch<GmailLabelResource>(accessToken, '/labels', {
      method: 'POST',
      body: JSON.stringify({
        name: label.name,
        labelListVisibility: label.labelListVisibility ?? 'labelShow',
        messageListVisibility: label.messageListVisibility ?? 'show',
        ...(label.color ? { color: label.color } : {}),
      }),
    });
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
      }
    );
    return mapGmailLabelResource(res, accountId);
  },

  async deleteLabel(accessToken: string, labelId: string): Promise<void> {
    await gmailFetch(accessToken, `/labels/${encodeURIComponent(labelId)}`, {
      method: 'DELETE',
    });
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
      params?.signal ? { signal: params.signal } : undefined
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
    signal?: AbortSignal
  ): Promise<{ thread: EmailThread; messages: EmailMessage[] }> {
    const search = new URLSearchParams({ format });
    if (format === 'metadata') {
      for (const h of METADATA_HEADERS) {
        search.append('metadataHeaders', h);
      }
    }
    const res = await gmailFetch<GmailThreadResource>(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}?${search.toString()}`,
      signal ? { signal } : undefined
    );
    return mapGmailThreadResource(res, accountId, format === 'full');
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
      }
    );
  },

  async trashThread(accessToken: string, threadId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}/trash`,
      { method: 'POST' }
    );
  },

  async untrashThread(accessToken: string, threadId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}/untrash`,
      { method: 'POST' }
    );
  },

  async deleteThread(accessToken: string, threadId: string): Promise<void> {
    await gmailFetch(accessToken, `/threads/${encodeURIComponent(threadId)}`, {
      method: 'DELETE',
    });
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
    return gmailFetch(accessToken, '/messages/send', {
      method: 'POST',
      body: JSON.stringify({
        raw,
        ...(params.threadId ? { threadId: params.threadId } : {}),
      }),
    });
  },

  async listDrafts(accessToken: string): Promise<Array<{ id: string }>> {
    const res = await gmailFetch<{ drafts?: Array<{ id: string }> }>(
      accessToken,
      '/drafts'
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
    return gmailFetch(accessToken, '/drafts', {
      method: 'POST',
      body: JSON.stringify({
        message: {
          raw,
          ...(params.threadId ? { threadId: params.threadId } : {}),
        },
      }),
    });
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
    return gmailFetch(accessToken, `/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PUT',
      body: JSON.stringify({
        message: {
          raw,
          ...(params.threadId ? { threadId: params.threadId } : {}),
        },
      }),
    });
  },

  async sendDraft(
    accessToken: string,
    draftId: string
  ): Promise<{ id: string; threadId: string }> {
    return gmailFetch(accessToken, '/drafts/send', {
      method: 'POST',
      body: JSON.stringify({ id: draftId }),
    });
  },

  async deleteDraft(accessToken: string, draftId: string): Promise<void> {
    await gmailFetch(accessToken, `/drafts/${encodeURIComponent(draftId)}`, {
      method: 'DELETE',
    });
  },

  async listFilters(
    accessToken: string,
    accountId: string,
    signal?: AbortSignal
  ): Promise<GmailFilter[]> {
    const res = await gmailFetch<{ filter?: GmailFilterResource[] }>(
      accessToken,
      '/settings/filters',
      signal ? { signal } : undefined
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
      }
    );
    return mapGmailFilterResource(res, accountId);
  },

  async deleteFilter(accessToken: string, filterId: string): Promise<void> {
    await gmailFetch(
      accessToken,
      `/settings/filters/${encodeURIComponent(filterId)}`,
      { method: 'DELETE' }
    );
  },

  async listHistory(
    accessToken: string,
    startHistoryId: string,
    params?: { pageToken?: string; signal?: AbortSignal }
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
      params?.signal ? { signal: params.signal } : undefined
    );
    return {
      history: res.history ?? [],
      historyId: res.historyId,
      nextPageToken: res.nextPageToken,
    };
  },
};
