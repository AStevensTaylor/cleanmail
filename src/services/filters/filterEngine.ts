import {
  EmailMessage,
  EmailThread,
  FilterAction,
  FilterCriteria,
  GmailFilter,
  GmailLabel,
  LabelNotifyOverride,
} from '@/types/mail';
import {
  matchesParsedQuery,
  parseGmailQuery,
} from '@/services/search/gmailQueryParser';

const CATEGORY_LABEL_IDS = [
  'CATEGORY_PERSONAL',
  'CATEGORY_SOCIAL',
  'CATEGORY_UPDATES',
  'CATEGORY_FORUMS',
  'CATEGORY_PROMOTIONS',
];

function matchPattern(haystack: string, pattern: string): boolean {
  const p = pattern.trim().toLowerCase();
  if (!p) return true;
  if (p.includes(' OR ')) {
    return p.split(/\s+OR\s+/i).some((part) => matchPattern(haystack, part));
  }
  if (p.startsWith('@')) {
    return haystack.toLowerCase().includes(p);
  }
  return haystack.toLowerCase().includes(p);
}

export function matchesFilterCriteria(
  message: EmailMessage,
  criteria: FilterCriteria,
  labels: GmailLabel[]
): boolean {
  if (criteria.from?.trim()) {
    const fromHaystack = `${message.from.name} ${message.from.email}`;
    if (!matchPattern(fromHaystack, criteria.from)) return false;
  }

  if (criteria.to?.trim()) {
    const toHaystack = [...message.to, ...message.cc]
      .map((a) => `${a.name} ${a.email}`)
      .join(' ');
    if (!matchPattern(toHaystack, criteria.to)) return false;
  }

  if (criteria.subject?.trim()) {
    if (!matchPattern(message.subject, criteria.subject)) return false;
  }

  if (criteria.hasAttachment && message.attachments.length === 0) {
    return false;
  }

  if (criteria.size !== undefined && criteria.size > 0) {
    const cmp = criteria.sizeComparison ?? 'larger';
    if (cmp === 'larger' && message.sizeBytes <= criteria.size) return false;
    if (cmp === 'smaller' && message.sizeBytes >= criteria.size) return false;
  }

  // Synthesize lightweight thread wrapper for query/negatedQuery matching
  const synthThread: EmailThread = {
    id: message.threadId,
    accountId: message.accountId,
    subject: message.subject,
    snippet: message.snippet,
    lastMessageDate: message.date,
    messageIds: [message.id],
    participants: [message.from, ...message.to],
    labelIds: message.labelIds,
    isUnread: message.isUnread,
    isStarred: message.isStarred,
    isImportant: message.isImportant,
    isMuted: false,
    hasAttachments: message.attachments.length > 0,
    magicCues: [],
    messageCount: 1,
  };

  if (criteria.query?.trim()) {
    const parsed = parseGmailQuery(`${criteria.query.trim()} in:anywhere`);
    if (!matchesParsedQuery(synthThread, [message], parsed, labels, message.date)) {
      return false;
    }
  }

  if (criteria.negatedQuery?.trim()) {
    const parsedNeg = parseGmailQuery(
      `${criteria.negatedQuery.trim()} in:anywhere`
    );
    if (
      matchesParsedQuery(synthThread, [message], parsedNeg, labels, message.date)
    ) {
      return false;
    }
  }

  return true;
}

export interface AppliedFilterOutcome {
  message: EmailMessage;
  notifyOverride?: LabelNotifyOverride;
  matchedFilterIds: string[];
  wasBlocked: boolean;
}

export function applyFilterAction(
  message: EmailMessage,
  action: FilterAction
): { message: EmailMessage; notifyOverride?: LabelNotifyOverride } {
  const labels = new Set(message.labelIds);
  let isUnread = message.isUnread;
  let isStarred = message.isStarred;
  let isImportant = message.isImportant;

  if (action.removeLabelIds) {
    for (const id of action.removeLabelIds) {
      labels.delete(id);
      if (id === 'UNREAD') isUnread = false;
      if (id === 'STARRED') isStarred = false;
      if (id === 'IMPORTANT') isImportant = false;
    }
  }

  if (action.addLabelIds) {
    for (const id of action.addLabelIds) {
      if (CATEGORY_LABEL_IDS.includes(id)) {
        for (const cat of CATEGORY_LABEL_IDS) labels.delete(cat);
      }
      labels.add(id);
      if (id === 'UNREAD') isUnread = true;
      if (id === 'STARRED') isStarred = true;
      if (id === 'IMPORTANT') isImportant = true;
    }
  }

  if (action.category) {
    for (const cat of CATEGORY_LABEL_IDS) labels.delete(cat);
    labels.add(action.category);
  }

  if (action.skipInbox) {
    labels.delete('INBOX');
  }

  if (action.markAsRead) {
    isUnread = false;
    labels.delete('UNREAD');
  }

  if (action.star) {
    isStarred = true;
    labels.add('STARRED');
  }

  if (action.markImportant) {
    isImportant = true;
    labels.add('IMPORTANT');
  }

  if (action.neverSpam) {
    labels.delete('SPAM');
  }

  if (action.deleteIt) {
    labels.delete('INBOX');
    labels.delete('SPAM');
    labels.add('TRASH');
  }

  if (labels.has('TRASH') || labels.has('SPAM')) {
    labels.delete('INBOX');
  }

  return {
    message: {
      ...message,
      labelIds: Array.from(labels),
      isUnread,
      isStarred,
      isImportant,
    },
    notifyOverride: action.notifyOverride,
  };
}

export function evaluateFiltersForIncomingMessage(
  message: EmailMessage,
  filters: GmailFilter[],
  blockedSenders: string[],
  labels: GmailLabel[]
): AppliedFilterOutcome {
  const senderLower = message.from.email.trim().toLowerCase();
  const isBlocked = blockedSenders.some(
    (b) => b.trim().toLowerCase() === senderLower
  );

  let current = { ...message };
  let notifyOverride: LabelNotifyOverride | undefined;
  const matchedFilterIds: string[] = [];

  if (isBlocked) {
    const labelSet = new Set(current.labelIds);
    labelSet.delete('INBOX');
    labelSet.delete('UNREAD');
    labelSet.add('SPAM');
    current = {
      ...current,
      labelIds: Array.from(labelSet),
      isUnread: false,
    };
    return {
      message: current,
      notifyOverride: 'never',
      matchedFilterIds: [],
      wasBlocked: true,
    };
  }

  for (const filter of filters) {
    if (!filter.enabled) continue;
    if (filter.accountId !== current.accountId && filter.accountId !== 'ALL') {
      continue;
    }
    if (matchesFilterCriteria(current, filter.criteria, labels)) {
      matchedFilterIds.push(filter.id);
      const outcome = applyFilterAction(current, filter.action);
      current = outcome.message;
      if (outcome.notifyOverride && outcome.notifyOverride !== 'default') {
        notifyOverride = outcome.notifyOverride;
      }
    }
  }

  return {
    message: current,
    notifyOverride,
    matchedFilterIds,
    wasBlocked: false,
  };
}

export function findThreadsMatchingFilter(
  threads: EmailThread[],
  messagesById: Record<string, EmailMessage>,
  criteria: FilterCriteria,
  labels: GmailLabel[],
  accountId?: string
): EmailThread[] {
  return threads.filter((thread) => {
    if (accountId && accountId !== 'ALL' && thread.accountId !== accountId) {
      return false;
    }
    return thread.messageIds.some((mid) => {
      const msg = messagesById[mid];
      return msg ? matchesFilterCriteria(msg, criteria, labels) : false;
    });
  });
}

export function syncThreadFromMessages(
  thread: EmailThread,
  messages: EmailMessage[]
): EmailThread {
  if (messages.length === 0) return thread;
  const labelUnion = new Set<string>();
  let isUnread = false;
  let isStarred = false;
  let isImportant = false;
  let hasAttachments = false;
  let lastMessageDate = 0;
  let latestMsg = messages[0];

  for (const m of messages) {
    for (const lbl of m.labelIds) {
      labelUnion.add(lbl);
    }
    if (m.isUnread) isUnread = true;
    if (m.isStarred) isStarred = true;
    if (m.isImportant) isImportant = true;
    if (m.attachments.length > 0) hasAttachments = true;
    if (m.date >= lastMessageDate) {
      lastMessageDate = m.date;
      latestMsg = m;
    }
  }

  if (isUnread) labelUnion.add('UNREAD');
  else labelUnion.delete('UNREAD');
  if (isStarred) labelUnion.add('STARRED');
  else labelUnion.delete('STARRED');
  if (isImportant) labelUnion.add('IMPORTANT');
  else labelUnion.delete('IMPORTANT');

  return {
    ...thread,
    labelIds: Array.from(labelUnion),
    isUnread,
    isStarred,
    isImportant,
    hasAttachments,
    lastMessageDate: Math.max(thread.lastMessageDate, lastMessageDate),
    snippet: latestMsg.snippet || thread.snippet,
    messageCount: messages.length,
  };
}

export function applyFilterRetroactively(
  threads: Record<string, EmailThread>,
  messages: Record<string, EmailMessage>,
  filter: GmailFilter,
  labels: GmailLabel[]
): {
  threads: Record<string, EmailThread>;
  messages: Record<string, EmailMessage>;
  affectedThreadsCount: number;
} {
  const nextMessages = { ...messages };
  const nextThreads = { ...threads };
  let affectedThreadsCount = 0;

  for (const thread of Object.values(threads)) {
    if (filter.accountId !== 'ALL' && thread.accountId !== filter.accountId) {
      continue;
    }
    const threadMsgs = thread.messageIds
      .map((id) => nextMessages[id])
      .filter((m): m is EmailMessage => Boolean(m));

    const matches = threadMsgs.some((m) =>
      matchesFilterCriteria(m, filter.criteria, labels)
    );
    if (!matches) continue;

    affectedThreadsCount++;
    const updatedThreadMsgs = threadMsgs.map((m) => {
      const outcome = applyFilterAction(m, filter.action);
      nextMessages[m.id] = outcome.message;
      return outcome.message;
    });

    nextThreads[thread.id] = syncThreadFromMessages(thread, updatedThreadMsgs);
  }

  return {
    threads: nextThreads,
    messages: nextMessages,
    affectedThreadsCount,
  };
}
