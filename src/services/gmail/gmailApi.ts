import {
  EmailAddress,
  EmailMessage,
  EmailThread,
  GmailFilter,
  GmailLabel,
} from '@/types/mail';
import {
  buildRfc2822RawEmail,
  extractHeaders,
  parseAddressHeader,
  parseGmailPayload,
  RawGmailHeader,
  RawGmailPayloadPart,
} from './mimeUtils';

const BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';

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

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Gmail API HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      message = errBody?.error?.message || message;
    } catch {
      // keep HTTP message
    }
    throw new GmailApiError(message, res.status);
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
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
  accountId: string
): EmailMessage {
  const labelIds = res.labelIds ?? [];
  const { rawMap, emailHeaders } = extractHeaders(res.payload?.headers ?? []);
  const { bodyText, bodyHtml, attachments } = parseGmailPayload(res.payload);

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
    snippet: res.snippet ?? bodyText.slice(0, 140),
    bodyText,
    bodyHtml,
    date,
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    isImportant: labelIds.includes('IMPORTANT'),
    isDraft: labelIds.includes('DRAFT'),
    isSent: labelIds.includes('SENT'),
    attachments,
    headers: emailHeaders,
    sizeBytes: res.sizeEstimate ?? bodyText.length,
  };
}

export function mapGmailThreadResource(
  res: GmailThreadResource,
  accountId: string
): { thread: EmailThread; messages: EmailMessage[] } {
  const messages = (res.messages ?? [])
    .map((m) => mapGmailMessageResource(m, accountId))
    .sort((a, b) => a.date - b.date);

  const labelSet = new Set<string>();
  const participantMap = new Map<string, EmailAddress>();
  let isUnread = false;
  let isStarred = false;
  let isImportant = false;
  let hasAttachments = false;

  for (const m of messages) {
    for (const l of m.labelIds) labelSet.add(l);
    participantMap.set(m.from.email.toLowerCase(), m.from);
    if (m.isUnread) isUnread = true;
    if (m.isStarred) isStarred = true;
    if (m.isImportant) isImportant = true;
    if (m.attachments.length > 0) hasAttachments = true;
  }

  const latest = messages[messages.length - 1];
  const thread: EmailThread = {
    id: res.id,
    accountId,
    subject: messages[0]?.subject ?? '(No subject)',
    snippet: latest?.snippet ?? '',
    lastMessageDate: latest?.date ?? Date.now(),
    messageIds: messages.map((m) => m.id),
    participants: Array.from(participantMap.values()),
    labelIds: Array.from(labelSet),
    isUnread,
    isStarred,
    isImportant,
    isMuted: false,
    hasAttachments,
    magicCues: [],
    messageCount: messages.length,
  };

  return { thread, messages };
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
  async getProfile(accessToken: string): Promise<{
    emailAddress: string;
    messagesTotal: number;
    threadsTotal: number;
    historyId: string;
  }> {
    return gmailFetch(accessToken, '/profile');
  },

  async listLabels(
    accessToken: string,
    accountId: string
  ): Promise<GmailLabel[]> {
    const res = await gmailFetch<{ labels?: GmailLabelResource[] }>(
      accessToken,
      '/labels'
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
    params?: { q?: string; labelIds?: string[]; maxResults?: number; pageToken?: string }
  ): Promise<{ threads: Array<{ id: string; historyId?: string }>; nextPageToken?: string }> {
    const search = new URLSearchParams();
    if (params?.q) search.set('q', params.q);
    if (params?.maxResults) search.set('maxResults', String(params.maxResults));
    if (params?.pageToken) search.set('pageToken', params.pageToken);
    if (params?.labelIds) {
      for (const lid of params.labelIds) search.append('labelIds', lid);
    }
    const qs = search.toString();
    const res = await gmailFetch<{
      threads?: Array<{ id: string; historyId?: string }>;
      nextPageToken?: string;
    }>(accessToken, `/threads${qs ? `?${qs}` : ''}`);
    return {
      threads: res.threads ?? [],
      nextPageToken: res.nextPageToken,
    };
  },

  async getThread(
    accessToken: string,
    accountId: string,
    threadId: string
  ): Promise<{ thread: EmailThread; messages: EmailMessage[] }> {
    const res = await gmailFetch<GmailThreadResource>(
      accessToken,
      `/threads/${encodeURIComponent(threadId)}?format=full`
    );
    return mapGmailThreadResource(res, accountId);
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
    accountId: string
  ): Promise<GmailFilter[]> {
    const res = await gmailFetch<{ filter?: GmailFilterResource[] }>(
      accessToken,
      '/settings/filters'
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
    startHistoryId: string
  ): Promise<{
    history: Array<{ id: string }>;
    historyId?: string;
  }> {
    const res = await gmailFetch<{
      history?: Array<{ id: string }>;
      historyId?: string;
    }>(
      accessToken,
      `/history?startHistoryId=${encodeURIComponent(startHistoryId)}`
    );
    return {
      history: res.history ?? [],
      historyId: res.historyId,
    };
  },
};
