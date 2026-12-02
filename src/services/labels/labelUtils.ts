import {
  AppSettings,
  EmailMessage,
  EmailThread,
  GmailLabel,
  LabelTreeNode,
  MailboxViewId,
  SystemLabelId,
} from '@/types/mail';

export interface SystemLabelMeta {
  id: MailboxViewId;
  title: string;
  icon: string;
  section: 'inbox' | 'category' | 'system';
  accentColor?: string;
}

export const SYSTEM_LABEL_REGISTRY: SystemLabelMeta[] = [
  { id: 'ALL_INBOXES', title: 'All inboxes', icon: 'all-inbox', section: 'inbox' },
  { id: 'PRIMARY', title: 'Primary', icon: 'inbox', section: 'inbox' },
  {
    id: 'CATEGORY_SOCIAL',
    title: 'Social',
    icon: 'people-outline',
    section: 'category',
    accentColor: '#1A73E8',
  },
  {
    id: 'CATEGORY_UPDATES',
    title: 'Updates',
    icon: 'info-outline',
    section: 'category',
    accentColor: '#E37400',
  },
  {
    id: 'CATEGORY_FORUMS',
    title: 'Forums',
    icon: 'forum',
    section: 'category',
    accentColor: '#8430CE',
  },
  {
    id: 'CATEGORY_PROMOTIONS',
    title: 'Promotions',
    icon: 'local-offer',
    section: 'category',
    accentColor: '#137333',
  },
  { id: 'STARRED', title: 'Starred', icon: 'star-border', section: 'system' },
  { id: 'SNOOZED', title: 'Snoozed', icon: 'schedule', section: 'system' },
  {
    id: 'IMPORTANT',
    title: 'Important',
    icon: 'label-important-outline',
    section: 'system',
  },
  { id: 'SENT', title: 'Sent', icon: 'send', section: 'system' },
  { id: 'SCHEDULED', title: 'Scheduled', icon: 'schedule-send', section: 'system' },
  { id: 'OUTBOX', title: 'Outbox', icon: 'outbox', section: 'system' },
  { id: 'DRAFT', title: 'Drafts', icon: 'insert-drive-file', section: 'system' },
  { id: 'ALL', title: 'All mail', icon: 'mail-outline', section: 'system' },
  { id: 'SPAM', title: 'Spam', icon: 'report-gmailerrorred', section: 'system' },
  { id: 'TRASH', title: 'Trash', icon: 'delete-outline', section: 'system' },
];

export function getViewTitle(
  viewId: MailboxViewId,
  labels: GmailLabel[]
): string {
  const sys = SYSTEM_LABEL_REGISTRY.find((s) => s.id === viewId);
  if (sys) return sys.title;
  const userLabel = labels.find((l) => l.id === viewId);
  return userLabel ? userLabel.name : String(viewId);
}

export function buildLabelTree(
  labels: GmailLabel[],
  unreadByLabel: Record<string, number>
): LabelTreeNode[] {
  const userLabels = labels
    .filter((l) => l.type === 'user')
    .sort((a, b) => a.name.localeCompare(b.name));

  // Deduplicate by fullPath when viewing across accounts
  const byPath = new Map<string, GmailLabel>();
  for (const lbl of userLabels) {
    if (!byPath.has(lbl.name)) {
      byPath.set(lbl.name, lbl);
    }
  }

  const nodeMap = new Map<string, LabelTreeNode>();
  const roots: LabelTreeNode[] = [];

  for (const lbl of byPath.values()) {
    const parts = lbl.name.split('/').map((p) => p.trim()).filter(Boolean);
    let currentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      currentPath = currentPath ? `${currentPath}/${seg}` : seg;
      let existing = nodeMap.get(currentPath);

      if (!existing) {
        const matchedLabel = byPath.get(currentPath) ?? {
          id: i === parts.length - 1 ? lbl.id : `virtual:${currentPath}`,
          accountId: lbl.accountId,
          name: currentPath,
          type: 'user',
          color: lbl.color,
        };
        const directUnread =
          unreadByLabel[matchedLabel.id] ??
          unreadByLabel[currentPath] ??
          0;
        existing = {
          id: matchedLabel.id,
          label: matchedLabel,
          segment: seg,
          fullPath: currentPath,
          depth: i,
          directUnread,
          totalUnread: directUnread,
          children: [],
        };
        nodeMap.set(currentPath, existing);

        if (i === 0) {
          roots.push(existing);
        } else {
          const parentPath = parts.slice(0, i).join('/');
          const parent = nodeMap.get(parentPath);
          if (parent) {
            parent.children.push(existing);
          } else {
            roots.push(existing);
          }
        }
      }
    }
  }

  function rollupUnread(node: LabelTreeNode): number {
    let total = node.directUnread;
    for (const child of node.children) {
      total += rollupUnread(child);
    }
    node.totalUnread = total;
    return total;
  }

  for (const r of roots) {
    rollupUnread(r);
  }

  return roots;
}

function isEnabledCategoryLabel(
  labelId: string,
  settings: AppSettings
): boolean {
  if (!settings.inboxCategoriesEnabled) return false;
  switch (labelId) {
    case 'CATEGORY_SOCIAL':
      return settings.enabledCategories.social;
    case 'CATEGORY_UPDATES':
      return settings.enabledCategories.updates;
    case 'CATEGORY_FORUMS':
      return settings.enabledCategories.forums;
    case 'CATEGORY_PROMOTIONS':
      return settings.enabledCategories.promotions;
    default:
      return false;
  }
}

export function threadMatchesMailboxView(
  thread: EmailThread,
  viewId: MailboxViewId,
  settings: AppSettings,
  labels?: GmailLabel[]
): boolean {
  const isTrash = thread.labelIds.includes('TRASH');
  const isSpam = thread.labelIds.includes('SPAM');

  switch (viewId) {
    case 'ALL_INBOXES':
    case 'INBOX':
      return thread.labelIds.includes('INBOX') && !isTrash && !isSpam;

    case 'PRIMARY': {
      if (!thread.labelIds.includes('INBOX') || isTrash || isSpam) return false;
      if (!settings.inboxCategoriesEnabled) return true;
      if (thread.labelIds.includes('CATEGORY_PERSONAL')) return true;
      const hasTabbedCategory = thread.labelIds.some((id) =>
        isEnabledCategoryLabel(id, settings)
      );
      return !hasTabbedCategory;
    }

    case 'CATEGORY_SOCIAL':
    case 'CATEGORY_UPDATES':
    case 'CATEGORY_FORUMS':
    case 'CATEGORY_PROMOTIONS':
      return (
        thread.labelIds.includes('INBOX') &&
        thread.labelIds.includes(viewId) &&
        !isTrash &&
        !isSpam
      );

    case 'CATEGORY_PERSONAL':
      return (
        thread.labelIds.includes('INBOX') &&
        !isTrash &&
        !isSpam &&
        (thread.labelIds.includes('CATEGORY_PERSONAL') ||
          !thread.labelIds.some((id) =>
            [
              'CATEGORY_SOCIAL',
              'CATEGORY_UPDATES',
              'CATEGORY_FORUMS',
              'CATEGORY_PROMOTIONS',
            ].includes(id)
          ))
      );

    case 'STARRED':
      return (
        (thread.isStarred || thread.labelIds.includes('STARRED')) &&
        !isTrash &&
        !isSpam
      );

    case 'SNOOZED':
      return (
        (thread.labelIds.includes('SNOOZED') || Boolean(thread.snoozedUntil)) &&
        !isTrash &&
        !isSpam
      );

    case 'IMPORTANT':
      return (
        (thread.isImportant || thread.labelIds.includes('IMPORTANT')) &&
        !isTrash &&
        !isSpam
      );

    case 'SENT':
      return thread.labelIds.includes('SENT') && !isTrash && !isSpam;

    case 'SCHEDULED':
      return thread.labelIds.includes('SCHEDULED') && !isTrash && !isSpam;

    case 'OUTBOX':
      return thread.labelIds.includes('OUTBOX') && !isTrash && !isSpam;

    case 'DRAFT':
      return thread.labelIds.includes('DRAFT') && !isTrash && !isSpam;

    case 'ALL':
      return !isTrash && !isSpam;

    case 'SPAM':
      return isSpam && !isTrash;

    case 'TRASH':
      return isTrash;

    case 'UNREAD':
      return thread.isUnread && !isTrash && !isSpam;

    default: {
      if (isTrash || isSpam) return false;
      if (thread.labelIds.includes(viewId)) return true;
      // Support selecting a virtual parent node in label tree (e.g. "virtual:Work")
      if (typeof viewId === 'string' && viewId.startsWith('virtual:') && labels) {
        const prefix = viewId.slice('virtual:'.length);
        return thread.labelIds.some((id) => {
          const lbl = labels.find((l) => l.id === id);
          return lbl && (lbl.name === prefix || lbl.name.startsWith(`${prefix}/`));
        });
      }
      return false;
    }
  }
}

/**
 * Returns threads for the given mailbox view, ALWAYS strictly sorted newest-first.
 */
export function getThreadsForMailbox(
  threads: EmailThread[],
  viewId: MailboxViewId,
  accountId: string,
  settings: AppSettings,
  labels?: GmailLabel[]
): EmailThread[] {
  const showAllAccounts = viewId === 'ALL_INBOXES' || accountId === 'ALL';
  return threads
    .filter((t) => {
      if (!showAllAccounts && t.accountId !== accountId) return false;
      return threadMatchesMailboxView(t, viewId, settings, labels);
    })
    .sort((a, b) => b.lastMessageDate - a.lastMessageDate);
}

export function computeUnreadCounts(
  threads: EmailThread[],
  accountId: string,
  settings: AppSettings,
  labels: GmailLabel[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  const viewsToCount: MailboxViewId[] = [
    'ALL_INBOXES',
    'PRIMARY',
    'CATEGORY_SOCIAL',
    'CATEGORY_UPDATES',
    'CATEGORY_FORUMS',
    'CATEGORY_PROMOTIONS',
    'STARRED',
    'SNOOZED',
    'IMPORTANT',
    'SENT',
    'SCHEDULED',
    'OUTBOX',
    'DRAFT',
    'ALL',
    'SPAM',
    'TRASH',
  ];

  for (const view of viewsToCount) {
    const matching = getThreadsForMailbox(
      threads,
      view,
      view === 'ALL_INBOXES' ? 'ALL' : accountId,
      settings,
      labels
    );
    if (view === 'DRAFT' || view === 'SNOOZED' || view === 'SCHEDULED' || view === 'OUTBOX') {
      counts[view] = matching.length;
    } else {
      counts[view] = matching.filter((t) => t.isUnread).length;
    }
  }

  for (const lbl of labels) {
    if (lbl.type !== 'user') continue;
    const matching = getThreadsForMailbox(threads, lbl.id, accountId, settings, labels);
    counts[lbl.id] = matching.filter((t) => t.isUnread).length;
  }

  return counts;
}

export function wakeExpiredSnoozes(
  threads: Record<string, EmailThread>,
  now = Date.now()
): { threads: Record<string, EmailThread>; wokenIds: string[] } {
  const wokenIds: string[] = [];
  let changed = false;
  const next: Record<string, EmailThread> = { ...threads };

  for (const [id, thread] of Object.entries(threads)) {
    if (thread.snoozedUntil && thread.snoozedUntil <= now) {
      changed = true;
      wokenIds.push(id);
      const labelSet = new Set(thread.labelIds);
      labelSet.delete('SNOOZED');
      labelSet.add('INBOX');
      labelSet.add('UNREAD');
      next[id] = {
        ...thread,
        snoozedUntil: undefined,
        isUnread: true,
        lastMessageDate: Math.max(thread.lastMessageDate, thread.snoozedUntil),
        labelIds: Array.from(labelSet),
      };
    }
  }

  return { threads: changed ? next : threads, wokenIds };
}

export function getDueScheduledMessages(
  messages: Record<string, EmailMessage>,
  now = Date.now()
): EmailMessage[] {
  return Object.values(messages).filter(
    (m) => m.scheduledAt !== undefined && m.scheduledAt <= now && !m.isSent
  );
}

export function isSystemLabelId(id: string): id is SystemLabelId {
  return SYSTEM_LABEL_REGISTRY.some((s) => s.id === id);
}
