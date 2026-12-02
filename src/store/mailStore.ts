import { create } from 'zustand';
import {
  Account,
  AICapabilities,
  AIProviderKind,
  AppSettings,
  ComposeDraft,
  EmailAddress,
  EmailMessage,
  EmailThread,
  FilterAction,
  FilterCriteria,
  GmailFilter,
  GmailLabel,
  GmailLabelColor,
  LabelNotifyOverride,
  MagicCueEntity,
  MailboxViewId,
  NotificationDecision,
  NotificationSettings,
  SearchFilterChips,
  SenderAffinity,
  UndoAction,
} from '@/types/mail';
import {
  clearPersistedState,
  enqueuePersistState,
  flushPersistedState,
  loadPersistedState,
  PersistedMailState,
} from '@/services/storage/statePersistence';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_NOTIFICATION_SETTINGS,
} from '@/store/defaults';
import {
  applyFilterRetroactively,
  evaluateFiltersForIncomingMessage,
  syncThreadFromMessages,
} from '@/services/filters/filterEngine';
import {
  getDueScheduledMessages,
  wakeExpiredSnoozes,
} from '@/services/labels/labelUtils';
import { aiEngine } from '@/services/ai/aiEngine';
import {
  evaluateEmailNotificationAsync,
  recordSenderEngagement,
  updateSenderAffinityFromFeedback,
} from '@/services/notifications/smartNotificationEngine';
import {
  configureNotifications,
  dispatchSmartNotification,
  registerBackgroundSyncTask,
} from '@/services/notifications/notificationService';
import {
  gmailApi,
  GmailApiError,
  GmailQuotaPriority,
  isRateLimitError,
} from '@/services/gmail/gmailApi';
import {
  clearAccountTokens,
  loadAccountTokens,
  refreshGoogleAccessToken,
  runGoogleOAuthPkce,
  saveAccountTokens,
} from '@/services/gmail/gmailAuth';
import { getAvatarColor, GMAIL_LABEL_COLORS } from '@/theme/colors';

export interface SyncProgressState {
  synced: number;
  total?: number;
  phase: string;
}

export interface MailStoreState {
  hydrated: boolean;
  accounts: Account[];
  activeAccountId: string;
  activeView: MailboxViewId;
  labels: GmailLabel[];
  threads: Record<string, EmailThread>;
  messages: Record<string, EmailMessage>;
  filters: GmailFilter[];
  vipSenders: string[];
  blockedSenders: string[];
  affinities: Record<string, SenderAffinity>;
  notificationLog: NotificationDecision[];
  activeBanner: NotificationDecision | null;
  settings: AppSettings;
  notificationSettings: NotificationSettings;
  searchQuery: string;
  searchChips: SearchFilterChips;
  searchSortOrder: 'newest' | 'oldest';
  recentSearches: string[];
  selectedThreadIds: string[];
  expandedLabelPaths: Record<string, boolean>;
  undoAction: UndoAction | null;
  aiCapabilities: AICapabilities;
  summarizingThreadIds: Record<string, boolean>;
  loadingBodyThreadIds: Record<string, boolean>;
  llamaDownloadProgress: Record<string, number>;
  isSyncing: boolean;
  syncError: string | null;
  syncProgress: SyncProgressState | null;
  viewPageTokens: Record<string, string | undefined>;
  dismissedCueIds: string[];
  dismissedActionItemKeys: string[];

  hydrate: () => Promise<void>;
  setActiveView: (viewId: MailboxViewId) => void;
  switchAccount: (accountId: string) => void;
  toggleSelectThread: (threadId: string) => void;
  selectAllThreads: (threadIds: string[]) => void;
  clearSelection: () => void;
  setSearchQuery: (query: string) => void;
  setSearchChips: (chips: SearchFilterChips) => void;
  toggleSearchSortOrder: () => void;
  addRecentSearch: (query: string) => void;

  archiveThreads: (threadIds: string[]) => void;
  trashThreads: (threadIds: string[]) => void;
  untrashThreads: (threadIds: string[]) => void;
  deleteThreadsForever: (threadIds: string[]) => void;
  setThreadsRead: (threadIds: string[], isUnread: boolean) => void;
  toggleStar: (threadId: string) => void;
  toggleImportant: (threadId: string) => void;
  toggleMute: (threadId: string) => void;
  reportSpam: (threadIds: string[]) => void;
  reportNotSpam: (threadIds: string[]) => void;
  snoozeThreads: (threadIds: string[], snoozedUntil: number) => void;
  unsnoozeThread: (threadId: string) => void;
  setThreadLabels: (
    threadId: string,
    addLabelIds: string[],
    removeLabelIds: string[]
  ) => void;
  moveThreadsToLabel: (threadIds: string[], targetLabelId: string) => void;
  emptyMailbox: (view: 'SPAM' | 'TRASH') => void;
  performUndo: () => void;
  dismissUndo: () => void;

  createLabel: (input: {
    name: string;
    accountId: string;
    color?: GmailLabelColor;
    labelListVisibility?: GmailLabel['labelListVisibility'];
    notifyOverride?: LabelNotifyOverride;
  }) => GmailLabel;
  updateLabel: (
    labelId: string,
    updates: Partial<
      Pick<
        GmailLabel,
        'name' | 'color' | 'labelListVisibility' | 'notifyOverride'
      >
    >
  ) => void;
  deleteLabel: (labelId: string) => void;
  toggleExpandedLabelPath: (path: string) => void;

  createFilter: (input: {
    accountId: string;
    name?: string;
    criteria: FilterCriteria;
    action: FilterAction;
    applyRetroactively?: boolean;
  }) => { filter: GmailFilter; affectedThreadsCount: number };
  updateFilter: (
    filterId: string,
    updates: Partial<Pick<GmailFilter, 'name' | 'enabled' | 'criteria' | 'action'>>
  ) => void;
  deleteFilter: (filterId: string) => void;
  blockSender: (email: string) => void;
  unblockSender: (email: string) => void;

  saveDraft: (draft: ComposeDraft) => string;
  deleteDraft: (threadId: string, draftMessageId?: string) => void;
  sendEmail: (
    draft: ComposeDraft
  ) => Promise<{ threadId: string; messageId: string }>;
  cancelScheduledSend: (threadId: string) => void;

  refreshAICapabilities: () => Promise<AICapabilities>;
  summarizeThread: (threadId: string, force?: boolean) => Promise<void>;
  downloadLlamaModel: (repoFile: string) => Promise<void>;
  removeLlamaModel: (repoFileOrPath: string) => Promise<void>;
  setAIProviderPreference: (provider: AIProviderKind | 'auto') => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => void;
  dismissMagicCue: (cueId: string) => void;
  dismissActionItem: (actionKey: string) => void;
  restoreDismissedCues: () => void;

  ingestIncomingMessage: (
    message: EmailMessage,
    targetThreadId?: string
  ) => Promise<NotificationDecision>;
  submitNotificationFeedback: (
    decisionId: string,
    feedback: 'wanted' | 'unwanted'
  ) => void;
  toggleVipSender: (email: string) => void;
  addVipSender: (email: string) => void;
  removeVipSender: (email: string) => void;
  updateNotificationSettings: (partial: Partial<NotificationSettings>) => void;
  dismissBanner: () => void;

  connectGmailAccount: () => Promise<Account>;
  removeAccount: (accountId: string) => Promise<void>;
  syncActiveAccount: () => Promise<void>;
  syncMailboxView: (viewId: MailboxViewId) => Promise<void>;
  loadMoreForActiveView: () => Promise<void>;
  loadThreadBody: (threadId: string) => Promise<void>;
  searchRemoteGmail: (query: string) => Promise<void>;
}

const DEFAULT_CAPABILITIES: AICapabilities = {
  activeProvider: 'heuristic',
  preferredProvider: 'auto',
  appleAvailable: false,
  androidAvailable: false,
  llamaAvailable: false,
  llamaDownloadedModels: [],
  platform: 'unknown',
};

const GMAIL_BATCH_SIZE = 20;
const FULL_SYNC_BATCH_CAP = 250;
const FULL_BODY_INITIAL_THRESHOLD = 80;
const VIEW_SYNC_COOLDOWN_MS = 60_000;

const accountSyncControllers = new Map<string, AbortController>();
const accountSyncGenerations = new Map<string, number>();
const activeFullSyncAccounts = new Set<string>();
const viewLastSyncedAt = new Map<string, number>();

function filterDismissedCues(
  cues: MagicCueEntity[],
  dismissedIds: string[]
): MagicCueEntity[] {
  if (!dismissedIds || dismissedIds.length === 0) return cues;
  const dismissedSet = new Set(dismissedIds);
  return cues.filter((c) => !dismissedSet.has(c.id));
}

function ensureAccountSyncContext(accountId: string): {
  generation: number;
  signal: AbortSignal;
} {
  const generation = accountSyncGenerations.get(accountId) ?? 1;
  accountSyncGenerations.set(accountId, generation);
  let controller = accountSyncControllers.get(accountId);
  if (!controller || controller.signal.aborted) {
    controller = new AbortController();
    accountSyncControllers.set(accountId, controller);
  }
  return { generation, signal: controller.signal };
}

function isSyncCancelled(
  accountId: string,
  generation: number,
  get: () => MailStoreState
): boolean {
  if ((accountSyncGenerations.get(accountId) ?? 0) !== generation) return true;
  const controller = accountSyncControllers.get(accountId);
  if (controller?.signal.aborted) return true;
  return !get().accounts.some((a) => a.id === accountId);
}

function cancelAccountSync(accountId: string): void {
  const nextGen = (accountSyncGenerations.get(accountId) ?? 1) + 1;
  accountSyncGenerations.set(accountId, nextGen);
  const controller = accountSyncControllers.get(accountId);
  if (controller && !controller.signal.aborted) {
    controller.abort();
  }
  accountSyncControllers.delete(accountId);
  activeFullSyncAccounts.delete(accountId);
  for (const key of Array.from(viewLastSyncedAt.keys())) {
    if (key.startsWith(`${accountId}:`)) {
      viewLastSyncedAt.delete(key);
    }
  }
}

function toPersistedState(state: MailStoreState): PersistedMailState {
  return {
    accounts: state.accounts,
    activeAccountId: state.activeAccountId,
    activeView: state.activeView,
    labels: state.labels,
    threads: state.threads,
    messages: state.messages,
    filters: state.filters,
    vipSenders: state.vipSenders,
    blockedSenders: state.blockedSenders,
    affinities: state.affinities,
    notificationLog: state.notificationLog,
    settings: state.settings,
    notificationSettings: state.notificationSettings,
    recentSearches: state.recentSearches,
    dismissedCueIds: state.dismissedCueIds,
    dismissedActionItemKeys: state.dismissedActionItemKeys,
  };
}

function persistState(state: MailStoreState): void {
  void enqueuePersistState(toPersistedState(state));
}

function buildUndoSnapshot(
  state: MailStoreState,
  threadIds: string[],
  label: string
): UndoAction {
  const snapThreads: Record<string, EmailThread> = {};
  const snapMessages: Record<string, EmailMessage> = {};
  for (const tid of threadIds) {
    const t = state.threads[tid];
    if (!t) continue;
    snapThreads[tid] = { ...t, labelIds: [...t.labelIds] };
    for (const mid of t.messageIds) {
      const m = state.messages[mid];
      if (m) {
        snapMessages[mid] = { ...m, labelIds: [...m.labelIds] };
      }
    }
  }
  return {
    id: `undo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    label,
    expiresAt: Date.now() + 8000,
    restoreSnapshot: { threads: snapThreads, messages: snapMessages },
  };
}

function parseEmailList(items: string[]): EmailAddress[] {
  return items
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => {
      const m = raw.match(/^(.*)<([^<>]+)>$/);
      if (m) {
        return {
          name: m[1].trim() || m[2].split('@')[0],
          email: m[2].trim(),
        };
      }
      return { name: raw.split('@')[0], email: raw };
    });
}

function mutateThreads(
  state: MailStoreState,
  threadIds: string[],
  undoLabel: string | null,
  mutator: (
    thread: EmailThread,
    msgs: EmailMessage[]
  ) => { thread: EmailThread; msgs: EmailMessage[] }
): Partial<MailStoreState> {
  const nextThreads = { ...state.threads };
  const nextMessages = { ...state.messages };
  const undoAction = undoLabel
    ? buildUndoSnapshot(state, threadIds, undoLabel)
    : state.undoAction;

  for (const tid of threadIds) {
    const thread = nextThreads[tid];
    if (!thread) continue;
    const msgs = thread.messageIds
      .map((mid) => nextMessages[mid])
      .filter((m): m is EmailMessage => Boolean(m));
    const updated = mutator(thread, msgs);
    nextThreads[tid] = updated.thread;
    for (const m of updated.msgs) {
      nextMessages[m.id] = m;
    }
  }

  return {
    threads: nextThreads,
    messages: nextMessages,
    undoAction,
    selectedThreadIds: [],
  };
}

async function getValidAccessToken(
  account: Account,
  forceRefresh = false
): Promise<string | null> {
  let token = account.accessToken;
  const stored = await loadAccountTokens(account.id);
  if (stored?.accessToken) {
    token = stored.accessToken;
  }
  const expiresAt = stored?.expiresAt ?? account.tokenExpiresAt;
  const refresh = stored?.refreshToken ?? account.refreshToken;

  if (
    (forceRefresh || (expiresAt && Date.now() >= expiresAt - 60_000)) &&
    refresh
  ) {
    const refreshed = await refreshGoogleAccessToken(refresh);
    const nextExpires = refreshed.expiresIn
      ? Date.now() + refreshed.expiresIn * 1000
      : undefined;
    await saveAccountTokens(account.id, {
      accessToken: refreshed.accessToken,
      refreshToken: refresh,
      expiresAt: nextExpires,
    });
    return refreshed.accessToken;
  }

  return token ?? null;
}

async function withValidToken<T>(
  accountId: string,
  get: () => MailStoreState,
  fn: (token: string, account: Account) => Promise<T>
): Promise<T> {
  const account = get().accounts.find((a) => a.id === accountId);
  if (!account) {
    throw new Error(`Account ${accountId} not found`);
  }
  const token = await getValidAccessToken(account, false);
  if (!token) {
    throw new GmailApiError('No valid OAuth access token for account', 401);
  }
  try {
    return await fn(token, account);
  } catch (err) {
    if (err instanceof GmailApiError && err.status === 401) {
      const latestAcc = get().accounts.find((a) => a.id === accountId) ?? account;
      const refreshed = await getValidAccessToken(latestAcc, true);
      if (refreshed && refreshed !== token) {
        return await fn(refreshed, latestAcc);
      }
    }
    throw err;
  }
}

function runOAuthSync(
  accountId: string,
  get: () => MailStoreState,
  set: (partial: Partial<MailStoreState>) => void,
  fn: (token: string, account: Account) => Promise<void>
): void {
  const account = get().accounts.find((a) => a.id === accountId);
  if (!account || account.mode !== 'oauth') return;
  void (async () => {
    try {
      await withValidToken(accountId, get, fn);
    } catch (err) {
      set({
        syncError:
          err instanceof Error ? err.message : 'Gmail background sync failed',
      });
    }
  })();
}

function syncThreadsModifyRemote(
  threadAccountPairs: Array<{ threadId: string; accountId: string }>,
  get: () => MailStoreState,
  set: (partial: Partial<MailStoreState>) => void,
  fn: (token: string, threadId: string) => Promise<void>
): void {
  for (const { threadId, accountId } of threadAccountPairs) {
    runOAuthSync(accountId, get, set, async (token) => {
      await fn(token, threadId);
    });
  }
}

interface GmailListQueryParams {
  labelIds?: string[];
  q?: string;
  includeSpamTrash?: boolean;
}

function buildGmailListParams(
  viewId: MailboxViewId
): GmailListQueryParams | null {
  switch (viewId) {
    case 'PRIMARY':
      return {
        labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
        includeSpamTrash: false,
      };
    case 'ALL_INBOXES':
    case 'INBOX':
      return { labelIds: ['INBOX'], includeSpamTrash: false };
    case 'CATEGORY_SOCIAL':
    case 'CATEGORY_UPDATES':
    case 'CATEGORY_FORUMS':
    case 'CATEGORY_PROMOTIONS':
      return { labelIds: ['INBOX', viewId], includeSpamTrash: false };
    case 'CATEGORY_PERSONAL':
      return { labelIds: ['INBOX', 'CATEGORY_PERSONAL'], includeSpamTrash: false };
    case 'STARRED':
    case 'IMPORTANT':
    case 'SENT':
    case 'DRAFT':
      return { labelIds: [viewId], includeSpamTrash: false };
    case 'SPAM':
    case 'TRASH':
      return { labelIds: [viewId], includeSpamTrash: true };
    case 'UNREAD':
      return { labelIds: ['UNREAD'], includeSpamTrash: false };
    case 'ALL':
      return { includeSpamTrash: false };
    case 'SNOOZED':
    case 'SCHEDULED':
    case 'OUTBOX':
      return null;
    default: {
      if (typeof viewId === 'string' && viewId.startsWith('virtual:')) {
        const prefix = viewId.slice('virtual:'.length);
        return { q: `label:"${prefix}"`, includeSpamTrash: false };
      }
      return { labelIds: [viewId], includeSpamTrash: false };
    }
  }
}

function countAccountThreads(
  threads: Record<string, EmailThread>,
  accountId: string
): number {
  let count = 0;
  for (const thr of Object.values(threads)) {
    if (thr.accountId === accountId) count++;
  }
  return count;
}

interface FetchedThreadBundle {
  thread: EmailThread;
  messages: EmailMessage[];
}

async function fetchThreadsBatched(options: {
  accountId: string;
  items: Array<{ id: string; historyId?: string }>;
  format: 'full' | 'metadata' | ((index: number, id: string) => 'full' | 'metadata');
  requireFullBody?: boolean;
  forceRefetch?: boolean;
  batchSize?: number;
  priority?: GmailQuotaPriority;
  signal?: AbortSignal;
  generation: number;
  getState: () => MailStoreState;
  onBatch: (
    fetched: FetchedThreadBundle[],
    deletedIds: string[],
    processedCount: number
  ) => void | Promise<void>;
}): Promise<{ fetchedCount: number; rateLimited: boolean }> {
  const seen = new Set<string>();
  const uniqueItems: Array<{ id: string; historyId?: string }> = [];
  for (const item of options.items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    uniqueItems.push(item);
  }

  const state = options.getState();
  const pending: Array<{
    id: string;
    historyId?: string;
    fmt: 'full' | 'metadata';
  }> = [];

  uniqueItems.forEach((item, idx) => {
    const desiredFormat =
      typeof options.format === 'function'
        ? options.format(idx, item.id)
        : options.format;
    const existing = state.threads[item.id];
    if (!options.forceRefetch && existing) {
      const historyMatches =
        item.historyId !== undefined && existing.historyId === item.historyId;
      const needsBodyUpgrade =
        desiredFormat === 'full' &&
        options.requireFullBody &&
        existing.messageIds.some(
          (mid) => state.messages[mid]?.bodyLoaded === false
        );
      if (historyMatches && !needsBodyUpgrade) {
        return;
      }
    }
    pending.push({ id: item.id, historyId: item.historyId, fmt: desiredFormat });
  });

  if (pending.length === 0) {
    return { fetchedCount: 0, rateLimited: false };
  }

  const batchSize = options.batchSize ?? GMAIL_BATCH_SIZE;
  const priority = options.priority ?? 'foreground';
  let totalFetched = 0;
  let rateLimited = false;

  for (let start = 0; start < pending.length; start += batchSize) {
    if (
      options.signal?.aborted ||
      isSyncCancelled(options.accountId, options.generation, options.getState)
    ) {
      break;
    }

    const slice = pending.slice(start, start + batchSize);
    let batchResult: {
      fetched: FetchedThreadBundle[];
      deletedIds: string[];
      rateLimited: boolean;
    };

    try {
      batchResult = await withValidToken(
        options.accountId,
        options.getState,
        (token) =>
          gmailApi.batchGetThreads(
            token,
            options.accountId,
            slice.map((item) => ({ id: item.id, format: item.fmt })),
            { signal: options.signal, priority }
          )
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        break;
      }
      if (err instanceof GmailApiError && err.status === 401) {
        throw err;
      }
      if (
        err instanceof GmailApiError &&
        isRateLimitError(err.status, err.message, err.code)
      ) {
        rateLimited = true;
        break;
      }
      continue;
    }

    if (
      options.signal?.aborted ||
      isSyncCancelled(options.accountId, options.generation, options.getState)
    ) {
      break;
    }

    totalFetched += batchResult.fetched.length;
    if (batchResult.fetched.length > 0 || batchResult.deletedIds.length > 0) {
      await options.onBatch(
        batchResult.fetched,
        batchResult.deletedIds,
        start + slice.length
      );
    }

    if (batchResult.rateLimited) {
      rateLimited = true;
      if (priority === 'background') {
        break;
      }
    }
  }

  return { fetchedCount: totalFetched, rateLimited };
}

function mergeFetchedBatchIntoState(
  state: MailStoreState,
  fetched: FetchedThreadBundle[],
  deletedIds: string[],
  accountId: string
): {
  threads: Record<string, EmailThread>;
  messages: Record<string, EmailMessage>;
  syncedThreadsCount: number;
} {
  const nextThreads = { ...state.threads };
  const nextMessages = { ...state.messages };

  for (const tid of deletedIds) {
    const existing = nextThreads[tid];
    if (existing) {
      for (const mid of existing.messageIds) {
        delete nextMessages[mid];
      }
      delete nextThreads[tid];
    }
  }

  for (const item of fetched) {
    const existing = nextThreads[item.thread.id];
    const cues = filterDismissedCues(
      item.messages.flatMap((m) => aiEngine.extractMagicCues(m)),
      state.dismissedCueIds
    );
    const existingCues = filterDismissedCues(
      existing?.magicCues ?? [],
      state.dismissedCueIds
    );

    const mergedMsgs: EmailMessage[] = [];
    for (const incomingMsg of item.messages) {
      const prevMsg = nextMessages[incomingMsg.id];
      // Do not downgrade an already loaded full message back to metadata snippet
      if (incomingMsg.bodyLoaded === false && prevMsg?.bodyLoaded === true) {
        const preserved: EmailMessage = {
          ...prevMsg,
          labelIds: incomingMsg.labelIds,
          isUnread: incomingMsg.isUnread,
          isStarred: incomingMsg.isStarred,
          isImportant: incomingMsg.isImportant,
          isDraft: incomingMsg.isDraft,
          isSent: incomingMsg.isSent,
        };
        nextMessages[incomingMsg.id] = preserved;
        mergedMsgs.push(preserved);
      } else {
        nextMessages[incomingMsg.id] = incomingMsg;
        mergedMsgs.push(incomingMsg);
      }
    }

    const summary =
      existing?.summary &&
      existing.summary.messageCountAtGeneration === item.thread.messageCount
        ? existing.summary
        : undefined;

    nextThreads[item.thread.id] = {
      ...item.thread,
      isMuted: existing?.isMuted ?? false,
      snoozedUntil: existing?.snoozedUntil,
      summary,
      magicCues: cues.length > 0 ? cues : existingCues,
      messageIds: mergedMsgs.map((m) => m.id),
    };
  }

  return {
    threads: nextThreads,
    messages: nextMessages,
    syncedThreadsCount: countAccountThreads(nextThreads, accountId),
  };
}

async function runFullAccountSync(
  accountId: string,
  generation: number,
  signal: AbortSignal,
  get: () => MailStoreState,
  set: (partial: Partial<MailStoreState> | ((s: MailStoreState) => Partial<MailStoreState>)) => void
): Promise<void> {
  if (activeFullSyncAccounts.has(accountId)) return;
  activeFullSyncAccounts.add(accountId);

  try {
    let fetchedNewCount = 0;

    while (!isSyncCancelled(accountId, generation, get)) {
      const acc = get().accounts.find((a) => a.id === accountId);
      if (!acc || acc.fullSyncComplete) break;
      if (fetchedNewCount >= FULL_SYNC_BATCH_CAP) break;

      const pageToken = acc.fullSyncPageToken;
      const listRes = await withValidToken(accountId, get, (token) =>
        gmailApi.listThreads(token, {
          maxResults: 100,
          includeSpamTrash: true,
          pageToken,
          signal,
          accountId,
          priority: 'background',
        })
      );

      if (isSyncCancelled(accountId, generation, get)) break;

      const existingCount = countAccountThreads(get().threads, accountId);

      const pageRes = await fetchThreadsBatched({
        accountId,
        items: listRes.threads,
        format: (idx) =>
          existingCount + idx < FULL_BODY_INITIAL_THRESHOLD &&
          fetchedNewCount + idx < 80
            ? 'full'
            : 'metadata',
        requireFullBody: false,
        batchSize: GMAIL_BATCH_SIZE,
        priority: 'background',
        signal,
        generation,
        getState: get,
        onBatch: (fetched, deletedIds) => {
          if (isSyncCancelled(accountId, generation, get)) return;
          set((s) => {
            const merged = mergeFetchedBatchIntoState(
              s,
              fetched,
              deletedIds,
              accountId
            );
            const currentAcc = s.accounts.find((a) => a.id === accountId);
            return {
              threads: merged.threads,
              messages: merged.messages,
              accounts: s.accounts.map((a) =>
                a.id === accountId
                  ? { ...a, syncedThreadsCount: merged.syncedThreadsCount }
                  : a
              ),
              syncProgress: {
                synced: merged.syncedThreadsCount,
                total: currentAcc?.totalThreadsEstimate,
                phase: 'Syncing older mail…',
              },
            };
          });
          persistState(get());
        },
      });

      fetchedNewCount += pageRes.fetchedCount;

      if (isSyncCancelled(accountId, generation, get)) break;

      // Preserve current pageToken on rate-limit so remaining page items resume cleanly later.
      if (pageRes.rateLimited) {
        break;
      }

      const nextToken = listRes.nextPageToken;
      const complete = !nextToken;

      set((s) => {
        const syncedTotal = countAccountThreads(s.threads, accountId);
        return {
          accounts: s.accounts.map((a) =>
            a.id === accountId
              ? {
                  ...a,
                  fullSyncPageToken: nextToken,
                  fullSyncComplete: complete,
                  syncedThreadsCount: syncedTotal,
                  lastSyncedAt: Date.now(),
                }
              : a
          ),
        };
      });
      persistState(get());

      if (complete) break;
    }
  } catch (err) {
    if (
      err instanceof GmailApiError &&
      isRateLimitError(err.status, err.message, err.code)
    ) {
      // Pause background full sync gracefully under quota limits without alarming banner
      return;
    }
    if (
      !(err instanceof Error && err.name === 'AbortError') &&
      !isSyncCancelled(accountId, generation, get)
    ) {
      set({
        syncError:
          err instanceof Error ? err.message : 'Background full sync failed',
      });
    }
  } finally {
    activeFullSyncAccounts.delete(accountId);
    if (activeFullSyncAccounts.size === 0 && !get().isSyncing) {
      set({ syncProgress: null });
    }
  }
}

export const useMailStore = create<MailStoreState>((set, get) => ({
  hydrated: false,
  accounts: [],
  activeAccountId: 'ALL',
  activeView: 'PRIMARY',
  labels: [],
  threads: {},
  messages: {},
  filters: [],
  vipSenders: [],
  blockedSenders: [],
  affinities: {},
  notificationLog: [],
  activeBanner: null,
  settings: DEFAULT_APP_SETTINGS,
  notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
  searchQuery: '',
  searchChips: {},
  searchSortOrder: 'newest',
  recentSearches: [],
  selectedThreadIds: [],
  expandedLabelPaths: {},
  undoAction: null,
  aiCapabilities: DEFAULT_CAPABILITIES,
  summarizingThreadIds: {},
  loadingBodyThreadIds: {},
  llamaDownloadProgress: {},
  isSyncing: false,
  syncError: null,
  syncProgress: null,
  viewPageTokens: {},
  dismissedCueIds: [],
  dismissedActionItemKeys: [],

  async hydrate() {
    if (get().hydrated) return;
    try {
      const loaded = await loadPersistedState();
      if (loaded) {
        const { threads: wokenThreads, wokenIds } = wakeExpiredSnoozes(
          loaded.state.threads ?? {}
        );
        set({
          hydrated: true,
          accounts: loaded.state.accounts,
          activeAccountId: loaded.state.activeAccountId,
          activeView: loaded.state.activeView,
          labels: loaded.state.labels,
          threads: wokenThreads,
          messages: loaded.state.messages,
          filters: loaded.state.filters,
          vipSenders: loaded.state.vipSenders,
          blockedSenders: loaded.state.blockedSenders,
          affinities: loaded.state.affinities,
          notificationLog: loaded.state.notificationLog,
          settings: loaded.state.settings,
          notificationSettings: loaded.state.notificationSettings,
          recentSearches: loaded.state.recentSearches,
          dismissedCueIds: loaded.state.dismissedCueIds ?? [],
          dismissedActionItemKeys: loaded.state.dismissedActionItemKeys ?? [],
          syncProgress: null,
          loadingBodyThreadIds: {},
          viewPageTokens: {},
        });
        if (wokenIds.length > 0) {
          persistState(get());
        }
      } else {
        set({
          hydrated: true,
          accounts: [],
          activeAccountId: 'ALL',
          activeView: 'PRIMARY',
          labels: [],
          threads: {},
          messages: {},
          filters: [],
          vipSenders: [],
          blockedSenders: [],
          affinities: {},
          notificationLog: [],
          activeBanner: null,
          settings: DEFAULT_APP_SETTINGS,
          notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
          recentSearches: [],
          dismissedCueIds: [],
          dismissedActionItemKeys: [],
          syncProgress: null,
          loadingBodyThreadIds: {},
          viewPageTokens: {},
        });
      }
    } catch {
      set({
        hydrated: true,
        accounts: [],
        activeAccountId: 'ALL',
        activeView: 'PRIMARY',
        labels: [],
        threads: {},
        messages: {},
        filters: [],
        vipSenders: [],
        blockedSenders: [],
        affinities: {},
        notificationLog: [],
        activeBanner: null,
        settings: DEFAULT_APP_SETTINGS,
        notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
        recentSearches: [],
        dismissedCueIds: [],
        dismissedActionItemKeys: [],
        syncProgress: null,
        loadingBodyThreadIds: {},
        viewPageTokens: {},
      });
    }

    void configureNotifications();
    void registerBackgroundSyncTask();
    void get().refreshAICapabilities();

    if (get().accounts.length > 0) {
      void get().syncActiveAccount();
    }
  },

  setActiveView(viewId) {
    set({ activeView: viewId, selectedThreadIds: [] });
    persistState(get());
    if (get().accounts.length > 0) {
      void get().syncMailboxView(viewId);
    }
  },

  switchAccount(accountId) {
    set({ activeAccountId: accountId, selectedThreadIds: [] });
    persistState(get());
  },

  toggleSelectThread(threadId) {
    const current = get().selectedThreadIds;
    const exists = current.includes(threadId);
    set({
      selectedThreadIds: exists
        ? current.filter((id) => id !== threadId)
        : [...current, threadId],
    });
  },

  selectAllThreads(threadIds) {
    set({ selectedThreadIds: threadIds });
  },

  clearSelection() {
    set({ selectedThreadIds: [] });
  },

  setSearchQuery(query) {
    set({ searchQuery: query });
  },

  setSearchChips(chips) {
    set({ searchChips: chips });
  },

  toggleSearchSortOrder() {
    set((s) => ({
      searchSortOrder: s.searchSortOrder === 'newest' ? 'oldest' : 'newest',
    }));
  },

  addRecentSearch(query) {
    const clean = query.trim();
    if (!clean) return;
    set((s) => ({
      recentSearches: [
        clean,
        ...s.recentSearches.filter((q) => q !== clean),
      ].slice(0, 12),
    }));
    persistState(get());
  },

  archiveThreads(threadIds) {
    const state = get();
    const nextAffinities = { ...state.affinities };
    const patch = mutateThreads(
      state,
      threadIds,
      threadIds.length === 1 ? 'Archived' : `Archived ${threadIds.length}`,
      (thread, msgs) => {
        if (thread.isUnread && msgs.length > 0) {
          const sender = msgs[msgs.length - 1].from;
          const key = sender.email.toLowerCase();
          nextAffinities[key] = recordSenderEngagement(
            nextAffinities[key],
            sender.email,
            sender.name,
            'quick_archived'
          );
        }
        const nextMsgs = msgs.map((m) => ({
          ...m,
          labelIds: m.labelIds.filter((l) => l !== 'INBOX' && l !== 'SNOOZED'),
        }));
        return {
          thread: {
            ...thread,
            snoozedUntil: undefined,
            labelIds: thread.labelIds.filter(
              (l) => l !== 'INBOX' && l !== 'SNOOZED'
            ),
          },
          msgs: nextMsgs,
        };
      }
    );
    set({ ...patch, affinities: nextAffinities });
    persistState(get());
    syncThreadsModifyRemote(
      threadIds
        .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
        .filter((x) => x.accountId),
      get,
      set,
      (token, tid) => gmailApi.modifyThread(token, tid, [], ['INBOX'])
    );
  },

  trashThreads(threadIds) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
      .filter((x) => x.accountId);
    const patch = mutateThreads(
      state,
      threadIds,
      threadIds.length === 1 ? 'Moved to Trash' : `Trashed ${threadIds.length}`,
      (thread, msgs) => {
        const nextMsgs = msgs.map((m) => {
          const setL = new Set(m.labelIds);
          setL.delete('INBOX');
          setL.delete('SNOOZED');
          setL.delete('SPAM');
          setL.add('TRASH');
          return { ...m, labelIds: Array.from(setL) };
        });
        const setT = new Set(thread.labelIds);
        setT.delete('INBOX');
        setT.delete('SNOOZED');
        setT.delete('SPAM');
        setT.add('TRASH');
        return {
          thread: {
            ...thread,
            snoozedUntil: undefined,
            labelIds: Array.from(setT),
          },
          msgs: nextMsgs,
        };
      }
    );
    set(patch);
    persistState(get());
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.trashThread(token, tid)
    );
  },

  untrashThreads(threadIds) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
      .filter((x) => x.accountId);
    const patch = mutateThreads(state, threadIds, 'Restored from Trash', (thread, msgs) => {
      const nextMsgs = msgs.map((m) => {
        const setL = new Set(m.labelIds);
        setL.delete('TRASH');
        setL.add('INBOX');
        return { ...m, labelIds: Array.from(setL) };
      });
      const setT = new Set(thread.labelIds);
      setT.delete('TRASH');
      setT.add('INBOX');
      return { thread: { ...thread, labelIds: Array.from(setT) }, msgs: nextMsgs };
    });
    set(patch);
    persistState(get());
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.untrashThread(token, tid)
    );
  },

  deleteThreadsForever(threadIds) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
      .filter((x) => x.accountId);
    const nextThreads = { ...state.threads };
    const nextMessages = { ...state.messages };
    for (const tid of threadIds) {
      const thr = nextThreads[tid];
      if (!thr) continue;
      for (const mid of thr.messageIds) {
        delete nextMessages[mid];
      }
      delete nextThreads[tid];
    }
    set({
      threads: nextThreads,
      messages: nextMessages,
      selectedThreadIds: [],
    });
    persistState(get());
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.deleteThread(token, tid)
    );
  },

  setThreadsRead(threadIds, isUnread) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
      .filter((x) => x.accountId);
    const nextAffinities = { ...state.affinities };
    const patch = mutateThreads(state, threadIds, null, (thread, msgs) => {
      if (!isUnread && msgs.length > 0) {
        const sender = msgs[msgs.length - 1].from;
        const key = sender.email.toLowerCase();
        nextAffinities[key] = recordSenderEngagement(
          nextAffinities[key],
          sender.email,
          sender.name,
          'opened'
        );
      }
      const nextMsgs = msgs.map((m) => {
        const setL = new Set(m.labelIds);
        if (isUnread) setL.add('UNREAD');
        else setL.delete('UNREAD');
        return { ...m, isUnread, labelIds: Array.from(setL) };
      });
      const setT = new Set(thread.labelIds);
      if (isUnread) setT.add('UNREAD');
      else setT.delete('UNREAD');
      return {
        thread: { ...thread, isUnread, labelIds: Array.from(setT) },
        msgs: nextMsgs,
      };
    });
    set({ ...patch, affinities: nextAffinities });
    persistState(get());
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.modifyThread(
        token,
        tid,
        isUnread ? ['UNREAD'] : [],
        isUnread ? [] : ['UNREAD']
      )
    );
  },

  toggleStar(threadId) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;
    const nextStar = !thread.isStarred;
    const nextAffinities = { ...state.affinities };
    const patch = mutateThreads(state, [threadId], null, (thr, msgs) => {
      if (nextStar && msgs.length > 0) {
        const sender = msgs[msgs.length - 1].from;
        const key = sender.email.toLowerCase();
        nextAffinities[key] = recordSenderEngagement(
          nextAffinities[key],
          sender.email,
          sender.name,
          'starred'
        );
      }
      const nextMsgs = msgs.map((m) => {
        const setL = new Set(m.labelIds);
        if (nextStar) setL.add('STARRED');
        else setL.delete('STARRED');
        return { ...m, isStarred: nextStar, labelIds: Array.from(setL) };
      });
      const setT = new Set(thr.labelIds);
      if (nextStar) setT.add('STARRED');
      else setT.delete('STARRED');
      return {
        thread: { ...thr, isStarred: nextStar, labelIds: Array.from(setT) },
        msgs: nextMsgs,
      };
    });
    set({ ...patch, affinities: nextAffinities });
    persistState(get());
    runOAuthSync(thread.accountId, get, set, (token) =>
      gmailApi.modifyThread(
        token,
        threadId,
        nextStar ? ['STARRED'] : [],
        nextStar ? [] : ['STARRED']
      )
    );
  },

  toggleImportant(threadId) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;
    const nextImp = !thread.isImportant;
    const patch = mutateThreads(state, [threadId], null, (thr, msgs) => {
      const nextMsgs = msgs.map((m) => {
        const setL = new Set(m.labelIds);
        if (nextImp) setL.add('IMPORTANT');
        else setL.delete('IMPORTANT');
        return { ...m, isImportant: nextImp, labelIds: Array.from(setL) };
      });
      const setT = new Set(thr.labelIds);
      if (nextImp) setT.add('IMPORTANT');
      else setT.delete('IMPORTANT');
      return {
        thread: { ...thr, isImportant: nextImp, labelIds: Array.from(setT) },
        msgs: nextMsgs,
      };
    });
    set(patch);
    persistState(get());
    runOAuthSync(thread.accountId, get, set, (token) =>
      gmailApi.modifyThread(
        token,
        threadId,
        nextImp ? ['IMPORTANT'] : [],
        nextImp ? [] : ['IMPORTANT']
      )
    );
  },

  toggleMute(threadId) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;
    const nextMuted = !thread.isMuted;
    const patch = mutateThreads(
      state,
      [threadId],
      nextMuted ? 'Muted conversation' : 'Unmuted conversation',
      (thr, msgs) => ({
        thread: {
          ...thr,
          isMuted: nextMuted,
          labelIds: nextMuted
            ? thr.labelIds.filter((l) => l !== 'INBOX')
            : thr.labelIds,
        },
        msgs,
      })
    );
    set(patch);
    persistState(get());
  },

  reportSpam(threadIds) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
      .filter((x) => x.accountId);
    const patch = mutateThreads(
      state,
      threadIds,
      'Reported spam',
      (thr, msgs) => {
        const nextMsgs = msgs.map((m) => {
          const setL = new Set(m.labelIds);
          setL.delete('INBOX');
          setL.delete('SNOOZED');
          setL.add('SPAM');
          return { ...m, labelIds: Array.from(setL) };
        });
        const setT = new Set(thr.labelIds);
        setT.delete('INBOX');
        setT.delete('SNOOZED');
        setT.add('SPAM');
        return {
          thread: {
            ...thr,
            snoozedUntil: undefined,
            labelIds: Array.from(setT),
          },
          msgs: nextMsgs,
        };
      }
    );
    set(patch);
    persistState(get());
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.modifyThread(token, tid, ['SPAM'], ['INBOX'])
    );
  },

  reportNotSpam(threadIds) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({ threadId: tid, accountId: state.threads[tid]?.accountId ?? '' }))
      .filter((x) => x.accountId);
    const patch = mutateThreads(
      state,
      threadIds,
      'Moved to Inbox',
      (thr, msgs) => {
        const nextMsgs = msgs.map((m) => {
          const setL = new Set(m.labelIds);
          setL.delete('SPAM');
          setL.add('INBOX');
          return { ...m, labelIds: Array.from(setL) };
        });
        const setT = new Set(thr.labelIds);
        setT.delete('SPAM');
        setT.add('INBOX');
        return { thread: { ...thr, labelIds: Array.from(setT) }, msgs: nextMsgs };
      }
    );
    set(patch);
    persistState(get());
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.modifyThread(token, tid, ['INBOX'], ['SPAM'])
    );
  },

  snoozeThreads(threadIds, snoozedUntil) {
    const state = get();
    const patch = mutateThreads(
      state,
      threadIds,
      'Snoozed',
      (thr, msgs) => {
        const nextMsgs = msgs.map((m) => {
          const setL = new Set(m.labelIds);
          setL.delete('INBOX');
          setL.add('SNOOZED');
          return { ...m, labelIds: Array.from(setL) };
        });
        const setT = new Set(thr.labelIds);
        setT.delete('INBOX');
        setT.add('SNOOZED');
        return {
          thread: {
            ...thr,
            snoozedUntil,
            labelIds: Array.from(setT),
          },
          msgs: nextMsgs,
        };
      }
    );
    set(patch);
    persistState(get());
  },

  unsnoozeThread(threadId) {
    const state = get();
    const patch = mutateThreads(state, [threadId], 'Unsnoozed', (thr, msgs) => {
      const nextMsgs = msgs.map((m) => {
        const setL = new Set(m.labelIds);
        setL.delete('SNOOZED');
        setL.add('INBOX');
        return { ...m, labelIds: Array.from(setL) };
      });
      const setT = new Set(thr.labelIds);
      setT.delete('SNOOZED');
      setT.add('INBOX');
      return {
        thread: {
          ...thr,
          snoozedUntil: undefined,
          labelIds: Array.from(setT),
        },
        msgs: nextMsgs,
      };
    });
    set(patch);
    persistState(get());
  },

  setThreadLabels(threadId, addLabelIds, removeLabelIds) {
    const state = get();
    const targetThread = state.threads[threadId];
    const categoryIds = [
      'CATEGORY_PERSONAL',
      'CATEGORY_SOCIAL',
      'CATEGORY_UPDATES',
      'CATEGORY_FORUMS',
      'CATEGORY_PROMOTIONS',
    ];
    const addingCat = addLabelIds.find((id) => categoryIds.includes(id));
    const removedCategories = addingCat && targetThread
      ? categoryIds.filter(
          (c) => c !== addingCat && targetThread.labelIds.includes(c)
        )
      : [];
    const effectiveRemoveIds = Array.from(
      new Set([...removeLabelIds, ...removedCategories])
    );

    const patch = mutateThreads(state, [threadId], null, (thr, msgs) => {
      const applyToSet = (existing: string[]) => {
        const setL = new Set(existing);
        for (const r of effectiveRemoveIds) setL.delete(r);
        if (addingCat) {
          for (const c of categoryIds) setL.delete(c);
        }
        for (const a of addLabelIds) setL.add(a);
        return Array.from(setL);
      };
      const nextMsgs = msgs.map((m) => ({
        ...m,
        labelIds: applyToSet(m.labelIds),
      }));
      return {
        thread: { ...thr, labelIds: applyToSet(thr.labelIds) },
        msgs: nextMsgs,
      };
    });
    set(patch);
    persistState(get());
    if (targetThread) {
      runOAuthSync(targetThread.accountId, get, set, (token) =>
        gmailApi.modifyThread(token, threadId, addLabelIds, effectiveRemoveIds)
      );
    }
  },

  moveThreadsToLabel(threadIds, targetLabelId) {
    const state = get();
    const pairs = threadIds
      .map((tid) => ({
        threadId: tid,
        accountId: state.threads[tid]?.accountId ?? '',
      }))
      .filter((x) => x.accountId);
    const patch = mutateThreads(
      state,
      threadIds,
      'Moved conversation',
      (thr, msgs) => {
        const updateSet = (existing: string[]) => {
          const setL = new Set(existing);
          setL.delete('INBOX');
          setL.delete('SNOOZED');
          setL.delete('TRASH');
          setL.delete('SPAM');
          if (targetLabelId !== 'ALL') {
            setL.add(targetLabelId);
          }
          return Array.from(setL);
        };
        return {
          thread: {
            ...thr,
            snoozedUntil: undefined,
            labelIds: updateSet(thr.labelIds),
          },
          msgs: msgs.map((m) => ({ ...m, labelIds: updateSet(m.labelIds) })),
        };
      }
    );
    set(patch);
    persistState(get());
    const addIds = targetLabelId !== 'ALL' ? [targetLabelId] : [];
    const removeIds = ['INBOX', 'TRASH', 'SPAM'];
    syncThreadsModifyRemote(pairs, get, set, (token, tid) =>
      gmailApi.modifyThread(token, tid, addIds, removeIds)
    );
  },

  emptyMailbox(view) {
    const state = get();
    const ids = Object.values(state.threads)
      .filter((t) => {
        if (
          state.activeAccountId !== 'ALL' &&
          t.accountId !== state.activeAccountId
        ) {
          return false;
        }
        return t.labelIds.includes(view);
      })
      .map((t) => t.id);
    if (ids.length === 0) return;
    get().deleteThreadsForever(ids);
  },

  performUndo() {
    const undo = get().undoAction;
    if (!undo) return;
    set((s) => ({
      threads: { ...s.threads, ...undo.restoreSnapshot.threads },
      messages: { ...s.messages, ...undo.restoreSnapshot.messages },
      undoAction: null,
    }));
    persistState(get());
  },

  dismissUndo() {
    set({ undoAction: null });
  },

  createLabel(input) {
    const fallbackColor =
      GMAIL_LABEL_COLORS[get().labels.length % GMAIL_LABEL_COLORS.length];
    const color = input.color ?? fallbackColor;
    const resolvedAccountId =
      input.accountId ||
      (get().activeAccountId !== 'ALL'
        ? get().activeAccountId
        : get().accounts[0]?.id ?? '');
    const newLabel: GmailLabel = {
      id: `lbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      accountId: resolvedAccountId,
      name: input.name.trim(),
      type: 'user',
      color: {
        backgroundColor: color.backgroundColor,
        textColor: color.textColor,
      },
      labelListVisibility: input.labelListVisibility ?? 'labelShow',
      notifyOverride: input.notifyOverride ?? 'default',
    };
    set((s) => ({ labels: [...s.labels, newLabel] }));
    persistState(get());

    if (resolvedAccountId) {
      runOAuthSync(resolvedAccountId, get, set, async (token, account) => {
        const remoteLabel = await gmailApi.createLabel(token, account.id, {
          name: newLabel.name,
          labelListVisibility: newLabel.labelListVisibility,
        });
        const current = get();
        const replaceId = (ids: string[]) =>
          ids.map((id) => (id === newLabel.id ? remoteLabel.id : id));
        const nextThreads: Record<string, EmailThread> = {};
        for (const [tid, thr] of Object.entries(current.threads)) {
          nextThreads[tid] = thr.labelIds.includes(newLabel.id)
            ? { ...thr, labelIds: replaceId(thr.labelIds) }
            : thr;
        }
        const nextMessages: Record<string, EmailMessage> = {};
        for (const [mid, msg] of Object.entries(current.messages)) {
          nextMessages[mid] = msg.labelIds.includes(newLabel.id)
            ? { ...msg, labelIds: replaceId(msg.labelIds) }
            : msg;
        }
        set({
          labels: current.labels.map((l) =>
            l.id === newLabel.id ? { ...l, id: remoteLabel.id } : l
          ),
          threads: nextThreads,
          messages: nextMessages,
          activeView:
            current.activeView === newLabel.id ? remoteLabel.id : current.activeView,
        });
        persistState(get());
      });
    }

    return newLabel;
  },

  updateLabel(labelId, updates) {
    const targetLabel = get().labels.find((l) => l.id === labelId);
    set((s) => ({
      labels: s.labels.map((l) =>
        l.id === labelId ? { ...l, ...updates } : l
      ),
    }));
    persistState(get());
    if (
      targetLabel?.accountId &&
      (updates.name !== undefined || updates.labelListVisibility !== undefined)
    ) {
      runOAuthSync(targetLabel.accountId, get, set, async (token, account) => {
        await gmailApi.updateLabel(token, account.id, labelId, {
          ...(updates.name !== undefined ? { name: updates.name } : {}),
          ...(updates.labelListVisibility !== undefined
            ? { labelListVisibility: updates.labelListVisibility }
            : {}),
        });
      });
    }
  },

  deleteLabel(labelId) {
    const state = get();
    const targetLabel = state.labels.find((l) => l.id === labelId);
    const nextThreads: Record<string, EmailThread> = {};
    for (const [tid, thr] of Object.entries(state.threads)) {
      nextThreads[tid] = thr.labelIds.includes(labelId)
        ? { ...thr, labelIds: thr.labelIds.filter((l) => l !== labelId) }
        : thr;
    }
    const nextMessages: Record<string, EmailMessage> = {};
    for (const [mid, msg] of Object.entries(state.messages)) {
      nextMessages[mid] = msg.labelIds.includes(labelId)
        ? { ...msg, labelIds: msg.labelIds.filter((l) => l !== labelId) }
        : msg;
    }
    set({
      labels: state.labels.filter((l) => l.id !== labelId),
      threads: nextThreads,
      messages: nextMessages,
      activeView: state.activeView === labelId ? 'PRIMARY' : state.activeView,
    });
    persistState(get());
    if (targetLabel?.accountId) {
      runOAuthSync(targetLabel.accountId, get, set, (token) =>
        gmailApi.deleteLabel(token, labelId)
      );
    }
  },

  toggleExpandedLabelPath(path) {
    set((s) => ({
      expandedLabelPaths: {
        ...s.expandedLabelPaths,
        [path]: !(s.expandedLabelPaths[path] ?? true),
      },
    }));
  },

  createFilter(input) {
    const state = get();
    const resolvedAccountId =
      input.accountId ||
      (state.activeAccountId !== 'ALL'
        ? state.activeAccountId
        : state.accounts[0]?.id ?? 'ALL');
    const newFilter: GmailFilter = {
      id: `flt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      accountId: resolvedAccountId,
      name: input.name?.trim() || undefined,
      enabled: true,
      criteria: input.criteria,
      action: input.action,
      createdAt: Date.now(),
      matchedCount: 0,
    };

    let nextThreads = state.threads;
    let nextMessages = state.messages;
    let affectedThreadsCount = 0;

    if (input.applyRetroactively) {
      const retro = applyFilterRetroactively(
        state.threads,
        state.messages,
        newFilter,
        state.labels
      );
      nextThreads = retro.threads;
      nextMessages = retro.messages;
      affectedThreadsCount = retro.affectedThreadsCount;
      newFilter.matchedCount = affectedThreadsCount;
    }

    set({
      filters: [newFilter, ...state.filters],
      threads: nextThreads,
      messages: nextMessages,
    });
    persistState(get());

    const syncTargetAccountId =
      resolvedAccountId === 'ALL'
        ? state.accounts[0]?.id ?? ''
        : resolvedAccountId;
    if (syncTargetAccountId) {
      runOAuthSync(syncTargetAccountId, get, set, async (token, account) => {
        const remoteFilter = await gmailApi.createFilter(token, account.id, {
          criteria: newFilter.criteria,
          action: newFilter.action,
        });
        set({
          filters: get().filters.map((f) =>
            f.id === newFilter.id ? { ...f, id: remoteFilter.id } : f
          ),
        });
        persistState(get());
      });
    }

    return { filter: newFilter, affectedThreadsCount };
  },

  updateFilter(filterId, updates) {
    set((s) => ({
      filters: s.filters.map((f) =>
        f.id === filterId ? { ...f, ...updates } : f
      ),
    }));
    persistState(get());
  },

  deleteFilter(filterId) {
    const state = get();
    const targetFilter = state.filters.find((f) => f.id === filterId);
    set((s) => ({
      filters: s.filters.filter((f) => f.id !== filterId),
    }));
    persistState(get());
    if (targetFilter) {
      const targetAccountId =
        targetFilter.accountId === 'ALL'
          ? state.accounts[0]?.id ?? ''
          : targetFilter.accountId;
      if (targetAccountId) {
        runOAuthSync(targetAccountId, get, set, (token) =>
          gmailApi.deleteFilter(token, filterId)
        );
      }
    }
  },

  blockSender(email) {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return;
    const state = get();
    const nextBlocked = Array.from(
      new Set([...state.blockedSenders, normalized])
    );
    const matchingThreadIds = Object.values(state.threads)
      .filter((t) =>
        t.messageIds.some(
          (mid) =>
            state.messages[mid]?.from.email.trim().toLowerCase() === normalized
        )
      )
      .map((t) => t.id);

    set({ blockedSenders: nextBlocked });
    if (matchingThreadIds.length > 0) {
      get().reportSpam(matchingThreadIds);
    } else {
      persistState(get());
    }
  },

  unblockSender(email) {
    const normalized = email.trim().toLowerCase();
    set((s) => ({
      blockedSenders: s.blockedSenders.filter(
        (b) => b.trim().toLowerCase() !== normalized
      ),
    }));
    persistState(get());
  },

  saveDraft(draft) {
    const state = get();
    const account =
      state.accounts.find((a) => a.id === draft.accountId) ?? state.accounts[0];
    if (!account) return draft.threadId ?? '';

    const now = Date.now();
    const threadId = draft.threadId || `thr_draft_${now}`;
    const draftMsgId = draft.draftMessageId || `msg_draft_${now}`;

    const to = parseEmailList(draft.to);
    const cc = parseEmailList(draft.cc);
    const bcc = parseEmailList(draft.bcc);

    const draftMessage: EmailMessage = {
      id: draftMsgId,
      threadId,
      accountId: account.id,
      from: { name: account.displayName, email: account.email },
      to,
      cc,
      bcc,
      subject: draft.subject.trim() || '(No subject)',
      snippet: draft.bodyText.trim().slice(0, 140),
      bodyText: draft.bodyText,
      date: now,
      labelIds: ['DRAFT'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: true,
      isSent: false,
      bodyLoaded: true,
      attachments: draft.attachments,
      headers: {},
      sizeBytes: Math.max(256, draft.bodyText.length),
    };

    const existingThread = state.threads[threadId];
    const nextMessages = { ...state.messages, [draftMsgId]: draftMessage };
    const threadMsgs = existingThread
      ? [
          ...existingThread.messageIds
            .filter((id) => id !== draftMsgId)
            .map((id) => nextMessages[id])
            .filter((m): m is EmailMessage => Boolean(m)),
          draftMessage,
        ]
      : [draftMessage];

    const baseThread: EmailThread = existingThread ?? {
      id: threadId,
      accountId: account.id,
      subject: draftMessage.subject,
      snippet: draftMessage.snippet,
      lastMessageDate: now,
      messageIds: [draftMsgId],
      participants: [draftMessage.from, ...to],
      labelIds: ['DRAFT'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isMuted: false,
      hasAttachments: draft.attachments.length > 0,
      magicCues: [],
      messageCount: 1,
    };

    const updatedThread = syncThreadFromMessages(
      {
        ...baseThread,
        messageIds: threadMsgs.map((m) => m.id),
      },
      threadMsgs
    );

    set({
      messages: nextMessages,
      threads: { ...state.threads, [threadId]: updatedThread },
    });
    persistState(get());
    return threadId;
  },

  deleteDraft(threadId, draftMessageId) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;

    const nextMessages = { ...state.messages };
    const targetDraftIds = draftMessageId
      ? [draftMessageId]
      : thread.messageIds.filter((id) => nextMessages[id]?.isDraft);

    for (const id of targetDraftIds) {
      delete nextMessages[id];
    }

    const remainingIds = thread.messageIds.filter(
      (id) => !targetDraftIds.includes(id)
    );
    const nextThreads = { ...state.threads };
    if (remainingIds.length === 0) {
      delete nextThreads[threadId];
    } else {
      const remMsgs = remainingIds
        .map((id) => nextMessages[id])
        .filter((m): m is EmailMessage => Boolean(m));
      nextThreads[threadId] = syncThreadFromMessages(
        { ...thread, messageIds: remainingIds },
        remMsgs
      );
    }

    set({ threads: nextThreads, messages: nextMessages });
    persistState(get());
  },

  async sendEmail(draft) {
    const state = get();
    const account =
      state.accounts.find((a) => a.id === draft.accountId) ?? state.accounts[0];
    if (!account) {
      throw new Error('Connect a Gmail account before sending email.');
    }

    const now = Date.now();
    const isScheduled = Boolean(draft.scheduledAt && draft.scheduledAt > now);
    let threadId = draft.threadId || `thr_sent_${now}`;
    let messageId = draft.draftMessageId || `msg_sent_${now}`;
    const to = parseEmailList(draft.to);
    const cc = parseEmailList(draft.cc);
    const bcc = parseEmailList(draft.bcc);

    const draftBodyLoaded = true;
    const newMessage: EmailMessage = {
      id: messageId,
      threadId,
      accountId: account.id,
      from: { name: account.displayName, email: account.email },
      to,
      cc,
      bcc,
      subject: draft.subject.trim() || '(No subject)',
      snippet: draft.bodyText.trim().slice(0, 140),
      bodyText: draft.bodyText,
      date: now,
      scheduledAt: isScheduled ? draft.scheduledAt : undefined,
      labelIds: isScheduled ? ['SCHEDULED'] : ['SENT'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: !isScheduled,
      bodyLoaded: draftBodyLoaded,
      attachments: draft.attachments,
      headers: {},
      sizeBytes: Math.max(256, draft.bodyText.length),
    };

    if (!isScheduled && account.mode === 'oauth') {
      const existingThread = state.threads[threadId];
      const prevMsg = existingThread?.messageIds.length
        ? state.messages[
            existingThread.messageIds[existingThread.messageIds.length - 1]
          ]
        : undefined;
      const sentRes = await withValidToken(account.id, get, (token) =>
        gmailApi.sendMessage(token, {
          from: newMessage.from,
          to,
          cc,
          bcc,
          subject: newMessage.subject,
          bodyText: newMessage.bodyText,
          threadId:
            existingThread && !threadId.startsWith('thr_draft_')
              ? threadId
              : undefined,
          inReplyTo: prevMsg?.headers.messageId,
          references: prevMsg?.headers.references || prevMsg?.headers.messageId,
        })
      );
      if (sentRes?.threadId) {
        threadId = sentRes.threadId;
        newMessage.threadId = sentRes.threadId;
      }
      if (sentRes?.id) {
        messageId = sentRes.id;
        newMessage.id = sentRes.id;
      }
    }

    const nextAffinities = { ...get().affinities };
    for (const recipient of to) {
      const key = recipient.email.toLowerCase();
      nextAffinities[key] = recordSenderEngagement(
        nextAffinities[key],
        recipient.email,
        recipient.name,
        'replied',
        now
      );
    }

    const latestState = get();
    const existingThread = latestState.threads[threadId];
    const nextMessages = { ...latestState.messages, [messageId]: newMessage };
    const threadMsgs = existingThread
      ? [
          ...existingThread.messageIds
            .filter((id) => id !== messageId)
            .map((id) => nextMessages[id])
            .filter((m): m is EmailMessage => Boolean(m)),
          newMessage,
        ]
      : [newMessage];

    const cues = aiEngine.extractMagicCues(newMessage);
    const baseThread: EmailThread = existingThread ?? {
      id: threadId,
      accountId: account.id,
      subject: newMessage.subject,
      snippet: newMessage.snippet,
      lastMessageDate: now,
      messageIds: [messageId],
      participants: [newMessage.from, ...to],
      labelIds: newMessage.labelIds,
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isMuted: false,
      hasAttachments: draft.attachments.length > 0,
      magicCues: [],
      messageCount: 1,
    };

    const synced = syncThreadFromMessages(
      {
        ...baseThread,
        messageIds: threadMsgs.map((m) => m.id),
        magicCues: [...baseThread.magicCues, ...cues],
      },
      threadMsgs
    );

    if (!threadMsgs.some((m) => m.isDraft)) {
      synced.labelIds = synced.labelIds.filter((l) => l !== 'DRAFT');
    }

    set({
      messages: nextMessages,
      threads: { ...latestState.threads, [threadId]: synced },
      affinities: nextAffinities,
    });
    persistState(get());
    return { threadId, messageId };
  },

  cancelScheduledSend(threadId) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;
    const patch = mutateThreads(
      state,
      [threadId],
      'Moved back to Drafts',
      (thr, msgs) => {
        const nextMsgs = msgs.map((m) => {
          if (!m.scheduledAt) return m;
          const setL = new Set(m.labelIds);
          setL.delete('SCHEDULED');
          setL.add('DRAFT');
          return {
            ...m,
            scheduledAt: undefined,
            isDraft: true,
            labelIds: Array.from(setL),
          };
        });
        const setT = new Set(thr.labelIds);
        setT.delete('SCHEDULED');
        setT.add('DRAFT');
        return {
          thread: { ...thr, labelIds: Array.from(setT) },
          msgs: nextMsgs,
        };
      }
    );
    set(patch);
    persistState(get());
  },

  async refreshAICapabilities() {
    const { settings } = get();
    const caps = await aiEngine.getCapabilities(
      settings.aiPreferredProvider,
      settings.activeLlamaModelPath
    );
    set({ aiCapabilities: caps });
    return caps;
  },

  async summarizeThread(threadId, force = false) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;

    if (
      !force &&
      thread.summary &&
      thread.summary.messageCountAtGeneration === thread.messageCount
    ) {
      return;
    }

    set((s) => ({
      summarizingThreadIds: { ...s.summarizingThreadIds, [threadId]: true },
    }));

    try {
      const msgs = thread.messageIds
        .map((id) => get().messages[id])
        .filter((m): m is EmailMessage => Boolean(m));
      const summary = await aiEngine.summarizeThread(thread, msgs, {
        preferredProvider: get().settings.aiPreferredProvider,
        activeLlamaModelPath: get().settings.activeLlamaModelPath,
      });

      set((s) => {
        const currentThread = s.threads[threadId];
        if (!currentThread) return s;
        return {
          threads: {
            ...s.threads,
            [threadId]: { ...currentThread, summary },
          },
          summarizingThreadIds: {
            ...s.summarizingThreadIds,
            [threadId]: false,
          },
        };
      });
      persistState(get());
    } catch {
      set((s) => ({
        summarizingThreadIds: { ...s.summarizingThreadIds, [threadId]: false },
      }));
    }
  },

  async downloadLlamaModel(repoFile) {
    set((s) => ({
      llamaDownloadProgress: { ...s.llamaDownloadProgress, [repoFile]: 1 },
    }));
    try {
      const path = await aiEngine.downloadLlamaModel(repoFile, (pct) => {
        set((s) => ({
          llamaDownloadProgress: {
            ...s.llamaDownloadProgress,
            [repoFile]: Math.max(1, Math.round(pct)),
          },
        }));
      });
      set((s) => {
        const nextProgress = { ...s.llamaDownloadProgress };
        delete nextProgress[repoFile];
        return {
          llamaDownloadProgress: nextProgress,
          settings: {
            ...s.settings,
            activeLlamaModelPath: path,
            aiPreferredProvider: 'llama',
          },
        };
      });
      persistState(get());
      await get().refreshAICapabilities();
    } catch (err) {
      set((s) => {
        const nextProgress = { ...s.llamaDownloadProgress };
        delete nextProgress[repoFile];
        return { llamaDownloadProgress: nextProgress };
      });
      throw err;
    }
  },

  async removeLlamaModel(repoFileOrPath) {
    await aiEngine.removeLlamaModel(repoFileOrPath);
    const { settings } = get();
    if (settings.activeLlamaModelPath === repoFileOrPath) {
      set({
        settings: {
          ...settings,
          activeLlamaModelPath: undefined,
          aiPreferredProvider: 'auto',
        },
      });
      persistState(get());
    }
    await get().refreshAICapabilities();
  },

  async setAIProviderPreference(provider) {
    set((s) => ({
      settings: { ...s.settings, aiPreferredProvider: provider },
    }));
    persistState(get());
    await get().refreshAICapabilities();
  },

  updateSettings(partial) {
    set((s) => ({
      settings: { ...s.settings, ...partial },
    }));
    persistState(get());
  },

  dismissMagicCue(cueId) {
    if (!cueId) return;
    set((s) => {
      const nextDismissed = s.dismissedCueIds.includes(cueId)
        ? s.dismissedCueIds
        : [cueId, ...s.dismissedCueIds].slice(0, 500);
      const nextThreads: Record<string, EmailThread> = {};
      for (const [tid, thr] of Object.entries(s.threads)) {
        const filtered = thr.magicCues.filter((c) => c.id !== cueId);
        nextThreads[tid] =
          filtered.length === thr.magicCues.length
            ? thr
            : { ...thr, magicCues: filtered };
      }
      return {
        dismissedCueIds: nextDismissed,
        threads: nextThreads,
      };
    });
    persistState(get());
  },

  dismissActionItem(actionKey) {
    if (!actionKey) return;
    set((s) => ({
      dismissedActionItemKeys: s.dismissedActionItemKeys.includes(actionKey)
        ? s.dismissedActionItemKeys
        : [actionKey, ...s.dismissedActionItemKeys].slice(0, 500),
    }));
    persistState(get());
  },

  restoreDismissedCues() {
    const state = get();
    const nextThreads: Record<string, EmailThread> = {};
    for (const [tid, thr] of Object.entries(state.threads)) {
      const msgs = thr.messageIds
        .map((mid) => state.messages[mid])
        .filter((m): m is EmailMessage => Boolean(m));
      const reExtracted = msgs.flatMap((m) => aiEngine.extractMagicCues(m));
      const mergedById = new Map<string, MagicCueEntity>();
      for (const c of thr.magicCues) mergedById.set(c.id, c);
      for (const c of reExtracted) mergedById.set(c.id, c);
      nextThreads[tid] = {
        ...thr,
        magicCues: Array.from(mergedById.values()),
      };
    }
    set({
      dismissedCueIds: [],
      dismissedActionItemKeys: [],
      threads: nextThreads,
    });
    persistState(get());
  },

  async ingestIncomingMessage(incomingMessage, targetThreadId) {
    const state = get();
    const account =
      state.accounts.find((a) => a.id === incomingMessage.accountId) ??
      state.accounts[0];
    if (!account) {
      throw new Error('No connected account available for incoming message.');
    }

    const filterOutcome = evaluateFiltersForIncomingMessage(
      incomingMessage,
      state.filters,
      state.blockedSenders,
      state.labels
    );
    const processedMsg = filterOutcome.message;

    const extractedCues = filterDismissedCues(
      aiEngine.extractMagicCues(processedMsg),
      state.dismissedCueIds
    );

    const threadId = targetThreadId || processedMsg.threadId;
    const existingThread = state.threads[threadId];
    const msgForThread: EmailMessage = { ...processedMsg, threadId };
    const nextMessages = { ...state.messages, [msgForThread.id]: msgForThread };

    const threadMsgs = existingThread
      ? [
          ...existingThread.messageIds
            .filter((id) => id !== msgForThread.id)
            .map((id) => nextMessages[id])
            .filter((m): m is EmailMessage => Boolean(m)),
          msgForThread,
        ]
      : [msgForThread];

    const userParticipated = threadMsgs.some(
      (m) => m.from.email.toLowerCase() === account.email.toLowerCase()
    );

    const existingParticipantEmails = new Set(
      (existingThread?.participants ?? []).map((p) => p.email.toLowerCase())
    );
    const participants = [...(existingThread?.participants ?? [])];
    if (!existingParticipantEmails.has(msgForThread.from.email.toLowerCase())) {
      participants.push(msgForThread.from);
    }

    const baseThread: EmailThread = existingThread ?? {
      id: threadId,
      accountId: account.id,
      subject: msgForThread.subject,
      snippet: msgForThread.snippet,
      lastMessageDate: msgForThread.date,
      messageIds: [msgForThread.id],
      participants,
      labelIds: msgForThread.labelIds,
      isUnread: msgForThread.isUnread,
      isStarred: msgForThread.isStarred,
      isImportant: msgForThread.isImportant,
      isMuted: false,
      hasAttachments: msgForThread.attachments.length > 0,
      magicCues: [],
      messageCount: 1,
    };

    const existingCueIds = new Set(baseThread.magicCues.map((c) => c.id));
    const mergedCues = filterDismissedCues(
      [
        ...extractedCues,
        ...baseThread.magicCues.filter((c) => !existingCueIds.has(c.id)),
      ],
      state.dismissedCueIds
    );

    const nextThread = syncThreadFromMessages(
      {
        ...baseThread,
        participants,
        messageIds: threadMsgs.map((m) => m.id),
        magicCues: mergedCues,
      },
      threadMsgs
    );

    const decision = await evaluateEmailNotificationAsync(
      msgForThread,
      nextThread,
      {
        accountEmail: account.email,
        settings: state.notificationSettings,
        vipSenders: state.vipSenders,
        blockedSenders: state.blockedSenders,
        affinities: state.affinities,
        labels: state.labels,
        magicCues: extractedCues,
        filterNotifyOverride: filterOutcome.notifyOverride,
        userParticipatedInThread: userParticipated,
        now: Date.now(),
      },
      {
        preferredProvider: state.settings.aiPreferredProvider,
        activeLlamaModelPath: state.settings.activeLlamaModelPath,
      }
    );

    const senderKey = msgForThread.from.email.toLowerCase();
    const nextAffinity = recordSenderEngagement(
      state.affinities[senderKey],
      msgForThread.from.email,
      msgForThread.from.name,
      'received',
      msgForThread.date
    );

    set((s) => ({
      messages: nextMessages,
      threads: { ...s.threads, [threadId]: nextThread },
      affinities: { ...s.affinities, [senderKey]: nextAffinity },
      notificationLog: [decision, ...s.notificationLog].slice(0, 120),
      activeBanner: decision.shouldNotify ? decision : s.activeBanner,
    }));
    persistState(get());

    if (decision.shouldNotify) {
      void dispatchSmartNotification(decision);
    }

    return decision;
  },

  submitNotificationFeedback(decisionId, feedback) {
    const state = get();
    const decision = state.notificationLog.find((d) => d.id === decisionId);
    if (!decision) return;
    const key = decision.senderEmail.trim().toLowerCase();
    const updatedAffinity = updateSenderAffinityFromFeedback(
      state.affinities[key],
      decision.senderEmail,
      decision.senderName,
      feedback
    );

    set({
      affinities: { ...state.affinities, [key]: updatedAffinity },
      notificationLog: state.notificationLog.map((d) =>
        d.id === decisionId ? { ...d, userFeedback: feedback } : d
      ),
    });
    persistState(get());
  },

  toggleVipSender(email) {
    const norm = email.trim().toLowerCase();
    if (!norm) return;
    const exists = get().vipSenders.some((v) => v.toLowerCase() === norm);
    set((s) => ({
      vipSenders: exists
        ? s.vipSenders.filter((v) => v.toLowerCase() !== norm)
        : [...s.vipSenders, norm],
    }));
    persistState(get());
  },

  addVipSender(email) {
    const norm = email.trim().toLowerCase();
    if (!norm) return;
    if (get().vipSenders.some((v) => v.toLowerCase() === norm)) return;
    set((s) => ({ vipSenders: [...s.vipSenders, norm] }));
    persistState(get());
  },

  removeVipSender(email) {
    const norm = email.trim().toLowerCase();
    set((s) => ({
      vipSenders: s.vipSenders.filter((v) => v.toLowerCase() !== norm),
    }));
    persistState(get());
  },

  updateNotificationSettings(partial) {
    set((s) => ({
      notificationSettings: { ...s.notificationSettings, ...partial },
    }));
    persistState(get());
  },

  dismissBanner() {
    set({ activeBanner: null });
  },

  async connectGmailAccount() {
    const tokens = await runGoogleOAuthPkce();
    const profile = await gmailApi.getProfile(tokens.accessToken);
    const accountId = `acc_${profile.emailAddress.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    const expiresAt = tokens.expiresIn
      ? Date.now() + tokens.expiresIn * 1000
      : undefined;

    await saveAccountTokens(accountId, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt,
    });

    const newAccount: Account = {
      id: accountId,
      email: profile.emailAddress,
      displayName: profile.emailAddress.split('@')[0],
      avatarColor: getAvatarColor(profile.emailAddress),
      mode: 'oauth',
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: expiresAt,
      lastSyncedAt: Date.now(),
      fullSyncComplete: false,
      totalThreadsEstimate: profile.threadsTotal,
    };

    set((s) => ({
      accounts: [
        ...s.accounts.filter((a) => a.id !== accountId),
        newAccount,
      ],
      activeAccountId: accountId,
      syncError: null,
    }));
    persistState(get());
    void get().syncActiveAccount();
    return newAccount;
  },

  async removeAccount(accountId) {
    cancelAccountSync(accountId);
    await clearAccountTokens(accountId);

    const state = get();
    const remainingAccounts = state.accounts.filter((a) => a.id !== accountId);
    const removedLabelIds = new Set(
      state.labels.filter((l) => l.accountId === accountId).map((l) => l.id)
    );

    const nextLabels = state.labels.filter((l) => l.accountId !== accountId);
    const nextThreads: Record<string, EmailThread> = {};
    const removedThreadIds = new Set<string>();
    for (const [tid, thr] of Object.entries(state.threads)) {
      if (thr.accountId !== accountId) {
        nextThreads[tid] = thr;
      } else {
        removedThreadIds.add(tid);
      }
    }

    for (const key of Array.from(viewLastSyncedAt.keys())) {
      if (key.startsWith(`${accountId}:`)) {
        viewLastSyncedAt.delete(key);
      }
    }

    const nextMessages: Record<string, EmailMessage> = {};
    for (const [mid, msg] of Object.entries(state.messages)) {
      if (msg.accountId !== accountId) {
        nextMessages[mid] = msg;
      }
    }

    const nextFilters = state.filters.filter((f) => f.accountId !== accountId);
    const nextNotificationLog = state.notificationLog.filter(
      (n) => n.accountId !== accountId
    );
    const nextViewPageTokens: Record<string, string | undefined> = {};
    for (const [key, val] of Object.entries(state.viewPageTokens)) {
      if (!key.startsWith(`${accountId}:`)) {
        nextViewPageTokens[key] = val;
      }
    }

    const nextSummarizing: Record<string, boolean> = {};
    for (const [tid, v] of Object.entries(state.summarizingThreadIds)) {
      if (nextThreads[tid]) nextSummarizing[tid] = v;
    }
    const nextLoadingBody: Record<string, boolean> = {};
    for (const [tid, v] of Object.entries(state.loadingBodyThreadIds)) {
      if (nextThreads[tid]) nextLoadingBody[tid] = v;
    }

    const nextActiveBanner =
      state.activeBanner?.accountId === accountId ? null : state.activeBanner;

    let nextUndo = state.undoAction;
    if (nextUndo) {
      const touchesRemoved = Object.values(
        nextUndo.restoreSnapshot.threads
      ).some((t) => t.accountId === accountId);
      if (touchesRemoved) {
        nextUndo = null;
      }
    }

    let nextActiveAccountId = state.activeAccountId;
    if (remainingAccounts.length === 0) {
      nextActiveAccountId = 'ALL';
    } else if (state.activeAccountId === accountId) {
      nextActiveAccountId =
        remainingAccounts.length === 1 ? remainingAccounts[0].id : 'ALL';
    }

    const nextActiveView = removedLabelIds.has(state.activeView)
      ? 'PRIMARY'
      : state.activeView;

    set({
      accounts: remainingAccounts,
      activeAccountId: nextActiveAccountId,
      activeView: nextActiveView,
      labels: nextLabels,
      threads: nextThreads,
      messages: nextMessages,
      filters: nextFilters,
      notificationLog: nextNotificationLog,
      activeBanner: nextActiveBanner,
      selectedThreadIds: state.selectedThreadIds.filter(
        (tid) => Boolean(nextThreads[tid])
      ),
      summarizingThreadIds: nextSummarizing,
      loadingBodyThreadIds: nextLoadingBody,
      undoAction: nextUndo,
      viewPageTokens: nextViewPageTokens,
      dismissedActionItemKeys: state.dismissedActionItemKeys.filter(
        (k) => !removedThreadIds.has(k.split('::')[0])
      ),
      syncError: remainingAccounts.length === 0 ? null : state.syncError,
      syncProgress: remainingAccounts.length === 0 ? null : state.syncProgress,
    });

    if (remainingAccounts.length === 0) {
      // Keep user preferences and non-account filters intact while guaranteeing zero stale account data on disk
      await flushPersistedState(toPersistedState(get()));
    } else {
      await flushPersistedState(toPersistedState(get()));
    }
  },

  async syncActiveAccount() {
    const state = get();
    const targetAccounts =
      state.activeAccountId === 'ALL'
        ? state.accounts
        : state.accounts.filter((a) => a.id === state.activeAccountId);

    if (targetAccounts.length === 0) {
      set({ isSyncing: false, syncError: null, syncProgress: null });
      return;
    }

    set({
      isSyncing: true,
      syncError: null,
      syncProgress: { synced: 0, phase: 'Connecting to Gmail…' },
    });

    const fullSyncStarts: Array<{
      accountId: string;
      generation: number;
      signal: AbortSignal;
    }> = [];

    try {
      const now = Date.now();
      const woken = wakeExpiredSnoozes(state.threads, now);
      const dueScheduled = getDueScheduledMessages(state.messages, now);
      let nextThreads = woken.threads;
      const nextMessages = { ...state.messages };

      for (const sm of dueScheduled) {
        const sentLabels = sm.labelIds.filter((l) => l !== 'SCHEDULED');
        if (!sentLabels.includes('SENT')) sentLabels.push('SENT');
        nextMessages[sm.id] = {
          ...sm,
          scheduledAt: undefined,
          isSent: true,
          labelIds: sentLabels,
          date: now,
        };
        const thr = nextThreads[sm.threadId];
        if (thr) {
          const thrMsgs = thr.messageIds
            .map((id) => nextMessages[id])
            .filter((m): m is EmailMessage => Boolean(m));
          nextThreads = {
            ...nextThreads,
            [thr.id]: syncThreadFromMessages(thr, thrMsgs),
          };
        }
      }

      if (woken.wokenIds.length > 0 || dueScheduled.length > 0) {
        set({ threads: nextThreads, messages: nextMessages });
      }

      for (const acc of targetAccounts) {
        const { generation, signal } = ensureAccountSyncContext(acc.id);
        if (isSyncCancelled(acc.id, generation, get)) continue;

        // Step A1: Profile + Labels + Filters
        const [profile, remoteLabels, remoteFilters] = await Promise.all([
          withValidToken(acc.id, get, (token) =>
            gmailApi.getProfile(token, signal, {
              accountId: acc.id,
              priority: 'foreground',
            })
          ),
          withValidToken(acc.id, get, (token) =>
            gmailApi.listLabels(token, acc.id, signal, {
              priority: 'foreground',
            })
          ),
          withValidToken(acc.id, get, (token) =>
            gmailApi.listFilters(token, acc.id, signal, {
              priority: 'foreground',
            })
          ).catch(() => null),
        ]);

        if (isSyncCancelled(acc.id, generation, get)) continue;

        const userRemoteLabels = remoteLabels.filter((l) => l.type === 'user');
        set((s) => ({
          labels: [
            ...s.labels.filter((l) => l.accountId !== acc.id),
            ...userRemoteLabels,
          ],
          filters:
            remoteFilters !== null
              ? [
                  ...s.filters.filter((f) => f.accountId !== acc.id),
                  ...remoteFilters,
                ]
              : s.filters,
          accounts: s.accounts.map((a) =>
            a.id === acc.id
              ? { ...a, totalThreadsEstimate: profile.threadsTotal }
              : a
          ),
        }));

        // Step A2: Incremental History sync if we have a saved historyId
        let historySyncedCleanly = false;
        if (acc.historyId) {
          set({
            syncProgress: {
              synced: countAccountThreads(get().threads, acc.id),
              total: profile.threadsTotal,
              phase: 'Checking recent changes…',
            },
          });

          try {
            const changedThreadIds = new Set<string>();
            let histPageToken: string | undefined;
            do {
              const histRes = await withValidToken(acc.id, get, (token) =>
                gmailApi.listHistory(token, acc.historyId!, {
                  pageToken: histPageToken,
                  signal,
                  accountId: acc.id,
                  priority: 'foreground',
                })
              );
              for (const rec of histRes.history) {
                for (const item of rec.messagesAdded ?? []) {
                  if (item.message?.threadId) changedThreadIds.add(item.message.threadId);
                }
                for (const item of rec.messagesDeleted ?? []) {
                  if (item.message?.threadId) changedThreadIds.add(item.message.threadId);
                }
                for (const item of rec.labelsAdded ?? []) {
                  if (item.message?.threadId) changedThreadIds.add(item.message.threadId);
                }
                for (const item of rec.labelsRemoved ?? []) {
                  if (item.message?.threadId) changedThreadIds.add(item.message.threadId);
                }
              }
              histPageToken = histRes.nextPageToken;
            } while (histPageToken && !isSyncCancelled(acc.id, generation, get));

            if (
              changedThreadIds.size > 0 &&
              !isSyncCancelled(acc.id, generation, get)
            ) {
              await fetchThreadsBatched({
                accountId: acc.id,
                items: Array.from(changedThreadIds).map((id) => ({ id })),
                format: 'full',
                requireFullBody: true,
                forceRefetch: true,
                batchSize: GMAIL_BATCH_SIZE,
                priority: 'foreground',
                signal,
                generation,
                getState: get,
                onBatch: (fetched, deletedIds) => {
                  if (isSyncCancelled(acc.id, generation, get)) return;
                  set((s) => {
                    const merged = mergeFetchedBatchIntoState(
                      s,
                      fetched,
                      deletedIds,
                      acc.id
                    );
                    return {
                      threads: merged.threads,
                      messages: merged.messages,
                      accounts: s.accounts.map((a) =>
                        a.id === acc.id
                          ? { ...a, syncedThreadsCount: merged.syncedThreadsCount }
                          : a
                      ),
                    };
                  });
                  persistState(get());
                },
              });
            }
            historySyncedCleanly = true;
          } catch (histErr) {
            // 404 means historyId expired; fall through cleanly to priority list refresh
            if (
              !(histErr instanceof GmailApiError && histErr.status === 404) &&
              !(histErr instanceof Error && histErr.name === 'AbortError')
            ) {
              throw histErr;
            }
          }
        }

        if (isSyncCancelled(acc.id, generation, get)) continue;

        // Step A3: Priority Views so Primary, Inbox & active mailbox populate on initial or expired-history sync
        const existingAccountThreads = countAccountThreads(get().threads, acc.id);
        if (!historySyncedCleanly || existingAccountThreads === 0) {
          const activeView = get().activeView;
          const activeViewQuery =
            activeView !== 'PRIMARY' &&
            activeView !== 'ALL_INBOXES' &&
            activeView !== 'INBOX' &&
            activeView !== 'ALL'
              ? buildGmailListParams(activeView)
              : null;

          const [primaryList, inboxList, allList, activeViewList] =
            await Promise.all([
              withValidToken(acc.id, get, (token) =>
                gmailApi.listThreads(token, {
                  labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
                  maxResults: 35,
                  signal,
                  accountId: acc.id,
                  priority: 'foreground',
                })
              ),
              withValidToken(acc.id, get, (token) =>
                gmailApi.listThreads(token, {
                  labelIds: ['INBOX'],
                  maxResults: 35,
                  signal,
                  accountId: acc.id,
                  priority: 'foreground',
                })
              ),
              withValidToken(acc.id, get, (token) =>
                gmailApi.listThreads(token, {
                  maxResults: 35,
                  includeSpamTrash: true,
                  signal,
                  accountId: acc.id,
                  priority: 'foreground',
                })
              ),
              activeViewQuery
                ? withValidToken(acc.id, get, (token) =>
                    gmailApi.listThreads(token, {
                      ...activeViewQuery,
                      maxResults: 35,
                      signal,
                      accountId: acc.id,
                      priority: 'foreground',
                    })
                  )
                : Promise.resolve(null),
            ]);

          if (isSyncCancelled(acc.id, generation, get)) continue;

          const syncedTs = Date.now();
          viewLastSyncedAt.set(`${acc.id}:PRIMARY`, syncedTs);
          viewLastSyncedAt.set(`${acc.id}:ALL_INBOXES`, syncedTs);
          viewLastSyncedAt.set(`${acc.id}:INBOX`, syncedTs);
          viewLastSyncedAt.set(`${acc.id}:ALL`, syncedTs);
          if (activeViewQuery) {
            viewLastSyncedAt.set(`${acc.id}:${activeView}`, syncedTs);
          }

          set((s) => ({
            viewPageTokens: {
              ...s.viewPageTokens,
              [`${acc.id}:PRIMARY`]:
                primaryList.nextPageToken ?? inboxList.nextPageToken,
              [`${acc.id}:ALL_INBOXES`]: inboxList.nextPageToken,
              [`${acc.id}:INBOX`]: inboxList.nextPageToken,
              [`${acc.id}:ALL`]: allList.nextPageToken,
              ...(activeViewQuery && activeViewList
                ? { [`${acc.id}:${activeView}`]: activeViewList.nextPageToken }
                : {}),
            },
          }));

          const priorityItems = [
            ...primaryList.threads,
            ...(activeViewList?.threads ?? []),
            ...inboxList.threads,
            ...allList.threads,
          ];

          set({
            syncProgress: {
              synced: countAccountThreads(get().threads, acc.id),
              total: profile.threadsTotal,
              phase: 'Syncing Primary & recent mail…',
            },
          });

          await fetchThreadsBatched({
            accountId: acc.id,
            items: priorityItems,
            format: 'full',
            requireFullBody: true,
            batchSize: GMAIL_BATCH_SIZE,
            priority: 'foreground',
            signal,
            generation,
            getState: get,
            onBatch: (fetched, deletedIds) => {
              if (isSyncCancelled(acc.id, generation, get)) return;
              set((s) => {
                const merged = mergeFetchedBatchIntoState(
                  s,
                  fetched,
                  deletedIds,
                  acc.id
                );
                return {
                  threads: merged.threads,
                  messages: merged.messages,
                  accounts: s.accounts.map((a) =>
                    a.id === acc.id
                      ? { ...a, syncedThreadsCount: merged.syncedThreadsCount }
                      : a
                  ),
                  syncProgress: {
                    synced: merged.syncedThreadsCount,
                    total: profile.threadsTotal,
                    phase: 'Syncing Primary & recent mail…',
                  },
                };
              });
              persistState(get());
            },
          });
        }

        if (isSyncCancelled(acc.id, generation, get)) continue;

        const latestSyncedCount = countAccountThreads(get().threads, acc.id);
        set((s) => ({
          accounts: s.accounts.map((a) =>
            a.id === acc.id
              ? {
                  ...a,
                  historyId: profile.historyId,
                  lastSyncedAt: Date.now(),
                  totalThreadsEstimate: profile.threadsTotal,
                  syncedThreadsCount: latestSyncedCount,
                }
              : a
          ),
        }));
        persistState(get());

        const refreshedAcc = get().accounts.find((a) => a.id === acc.id);
        if (
          refreshedAcc &&
          !refreshedAcc.fullSyncComplete &&
          !activeFullSyncAccounts.has(acc.id)
        ) {
          fullSyncStarts.push({ accountId: acc.id, generation, signal });
        }
      }

      set({ isSyncing: false });
      if (fullSyncStarts.length === 0 && activeFullSyncAccounts.size === 0) {
        set({ syncProgress: null });
      }
      persistState(get());

      // Step A4: Non-blocking Phase B background full mailbox sync
      for (const item of fullSyncStarts) {
        void runFullAccountSync(
          item.accountId,
          item.generation,
          item.signal,
          get,
          set
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        set({
          isSyncing: false,
          syncProgress: activeFullSyncAccounts.size > 0 ? get().syncProgress : null,
        });
        return;
      }
      set({
        isSyncing: false,
        syncProgress: null,
        syncError: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  },

  async syncMailboxView(viewId) {
    const queryParams = buildGmailListParams(viewId);
    if (!queryParams) return;

    const state = get();
    const targetAccounts =
      viewId === 'ALL_INBOXES' || state.activeAccountId === 'ALL'
        ? state.accounts
        : state.accounts.filter((a) => a.id === state.activeAccountId);

    if (targetAccounts.length === 0) return;

    try {
      for (const acc of targetAccounts) {
        const viewKey = `${acc.id}:${viewId}`;
        const lastSynced = viewLastSyncedAt.get(viewKey) ?? 0;
        if (
          Date.now() - lastSynced < VIEW_SYNC_COOLDOWN_MS &&
          countAccountThreads(get().threads, acc.id) > 0
        ) {
          continue;
        }

        const { generation, signal } = ensureAccountSyncContext(acc.id);
        if (isSyncCancelled(acc.id, generation, get)) continue;

        let listRes = await withValidToken(acc.id, get, (token) =>
          gmailApi.listThreads(token, {
            ...queryParams,
            maxResults: 35,
            signal,
            accountId: acc.id,
            priority: 'foreground',
          })
        );

        // Fallback for Gmail accounts where Inbox categories/tabs are not active
        if (viewId === 'PRIMARY' && listRes.threads.length === 0) {
          listRes = await withValidToken(acc.id, get, (token) =>
            gmailApi.listThreads(token, {
              labelIds: ['INBOX'],
              maxResults: 35,
              signal,
              accountId: acc.id,
              priority: 'foreground',
            })
          );
        }

        if (isSyncCancelled(acc.id, generation, get)) continue;

        viewLastSyncedAt.set(viewKey, Date.now());
        set((s) => ({
          viewPageTokens: {
            ...s.viewPageTokens,
            [viewKey]: listRes.nextPageToken,
          },
        }));

        await fetchThreadsBatched({
          accountId: acc.id,
          items: listRes.threads,
          format: (idx) => (idx < 25 ? 'full' : 'metadata'),
          requireFullBody: false,
          batchSize: GMAIL_BATCH_SIZE,
          priority: 'foreground',
          signal,
          generation,
          getState: get,
          onBatch: (fetched, deletedIds) => {
            if (isSyncCancelled(acc.id, generation, get)) return;
            set((s) => {
              const merged = mergeFetchedBatchIntoState(
                s,
                fetched,
                deletedIds,
                acc.id
              );
              return {
                threads: merged.threads,
                messages: merged.messages,
                accounts: s.accounts.map((a) =>
                  a.id === acc.id
                    ? { ...a, syncedThreadsCount: merged.syncedThreadsCount }
                    : a
                ),
              };
            });
            persistState(get());
          },
        });
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      set({
        syncError: err instanceof Error ? err.message : 'View sync failed',
      });
    }
  },

  async loadMoreForActiveView() {
    const state = get();
    const viewId = state.activeView;
    const queryParams = buildGmailListParams(viewId);
    const targetAccounts =
      viewId === 'ALL_INBOXES' || state.activeAccountId === 'ALL'
        ? state.accounts
        : state.accounts.filter((a) => a.id === state.activeAccountId);

    if (targetAccounts.length === 0) return;

    let handledAnyViewPage = false;

    if (queryParams) {
      for (const acc of targetAccounts) {
        const pageKey = `${acc.id}:${viewId}`;
        const pageToken = state.viewPageTokens[pageKey];
        if (!pageToken) continue;

        handledAnyViewPage = true;
        const { generation, signal } = ensureAccountSyncContext(acc.id);
        set({ isSyncing: true, syncError: null });

        try {
          const listRes = await withValidToken(acc.id, get, (token) =>
            gmailApi.listThreads(token, {
              ...queryParams,
              maxResults: 40,
              pageToken,
              signal,
              accountId: acc.id,
              priority: 'foreground',
            })
          );

          if (isSyncCancelled(acc.id, generation, get)) continue;

          set((s) => ({
            viewPageTokens: {
              ...s.viewPageTokens,
              [pageKey]: listRes.nextPageToken,
            },
          }));

          await fetchThreadsBatched({
            accountId: acc.id,
            items: listRes.threads,
            format: (idx) => (idx < 25 ? 'full' : 'metadata'),
            requireFullBody: false,
            batchSize: GMAIL_BATCH_SIZE,
            priority: 'foreground',
            signal,
            generation,
            getState: get,
            onBatch: (fetched, deletedIds) => {
              if (isSyncCancelled(acc.id, generation, get)) return;
              set((s) => {
                const merged = mergeFetchedBatchIntoState(
                  s,
                  fetched,
                  deletedIds,
                  acc.id
                );
                return {
                  threads: merged.threads,
                  messages: merged.messages,
                  accounts: s.accounts.map((a) =>
                    a.id === acc.id
                      ? { ...a, syncedThreadsCount: merged.syncedThreadsCount }
                      : a
                  ),
                };
              });
              persistState(get());
            },
          });
        } catch (err) {
          if (!(err instanceof Error && err.name === 'AbortError')) {
            set({
              syncError:
                err instanceof Error ? err.message : 'Failed loading older mail',
            });
          }
        } finally {
          set({ isSyncing: false });
        }
      }
    }

    if (!handledAnyViewPage) {
      for (const acc of targetAccounts) {
        if (!acc.fullSyncComplete && !activeFullSyncAccounts.has(acc.id)) {
          const { generation, signal } = ensureAccountSyncContext(acc.id);
          void runFullAccountSync(acc.id, generation, signal, get, set);
        }
      }
    }
  },

  async loadThreadBody(threadId) {
    const state = get();
    const thread = state.threads[threadId];
    if (!thread) return;
    if (state.loadingBodyThreadIds[threadId]) return;

    const needsBody =
      thread.messageIds.length === 0 ||
      thread.messageIds.some((mid) => state.messages[mid]?.bodyLoaded === false);
    if (!needsBody) return;

    const account = state.accounts.find((a) => a.id === thread.accountId);
    if (!account) return;

    const { generation, signal } = ensureAccountSyncContext(account.id);
    set((s) => ({
      loadingBodyThreadIds: { ...s.loadingBodyThreadIds, [threadId]: true },
    }));

    try {
      const fullBundle = await withValidToken(account.id, get, (token) =>
        gmailApi.getThread(
          token,
          account.id,
          threadId,
          'full',
          signal,
          'foreground'
        )
      );

      if (isSyncCancelled(account.id, generation, get)) return;

      set((s) => {
        const currentThr = s.threads[threadId];
        const nextMsgs = { ...s.messages };
        for (const m of fullBundle.messages) {
          nextMsgs[m.id] = { ...m, bodyLoaded: true };
        }
        const nextLoading = { ...s.loadingBodyThreadIds };
        delete nextLoading[threadId];

        const cues = filterDismissedCues(
          fullBundle.messages.flatMap((m) => aiEngine.extractMagicCues(m)),
          s.dismissedCueIds
        );
        const existingCues = filterDismissedCues(
          currentThr?.magicCues ?? [],
          s.dismissedCueIds
        );

        return {
          messages: nextMsgs,
          threads: {
            ...s.threads,
            [threadId]: {
              ...fullBundle.thread,
              isMuted: currentThr?.isMuted ?? false,
              snoozedUntil: currentThr?.snoozedUntil,
              summary: currentThr?.summary,
              magicCues: cues.length > 0 ? cues : existingCues,
            },
          },
          loadingBodyThreadIds: nextLoading,
        };
      });
      persistState(get());
    } catch (err) {
      set((s) => {
        const nextLoading = { ...s.loadingBodyThreadIds };
        delete nextLoading[threadId];
        return {
          loadingBodyThreadIds: nextLoading,
          ...(err instanceof Error && err.name === 'AbortError'
            ? {}
            : {
                syncError:
                  err instanceof Error ? err.message : 'Failed to load message body',
              }),
        };
      });
    }
  },

  async searchRemoteGmail(query) {
    const trimmed = query.trim();
    if (!trimmed) return;

    const state = get();
    const targetAccounts =
      state.activeAccountId === 'ALL'
        ? state.accounts
        : state.accounts.filter((a) => a.id === state.activeAccountId);

    if (targetAccounts.length === 0) return;

    set({ isSyncing: true, syncError: null });
    const includeSpamTrash = /\bin:(anywhere|spam|trash)\b/i.test(trimmed);

    try {
      for (const acc of targetAccounts) {
        const { generation, signal } = ensureAccountSyncContext(acc.id);
        if (isSyncCancelled(acc.id, generation, get)) continue;

        const listRes = await withValidToken(acc.id, get, (token) =>
          gmailApi.listThreads(token, {
            q: trimmed,
            maxResults: 40,
            includeSpamTrash,
            signal,
            accountId: acc.id,
            priority: 'foreground',
          })
        );

        if (isSyncCancelled(acc.id, generation, get)) continue;

        await fetchThreadsBatched({
          accountId: acc.id,
          items: listRes.threads,
          format: (idx) => (idx < 20 ? 'full' : 'metadata'),
          requireFullBody: false,
          batchSize: GMAIL_BATCH_SIZE,
          priority: 'foreground',
          signal,
          generation,
          getState: get,
          onBatch: (fetched, deletedIds) => {
            if (isSyncCancelled(acc.id, generation, get)) return;
            set((s) => {
              const merged = mergeFetchedBatchIntoState(
                s,
                fetched,
                deletedIds,
                acc.id
              );
              return {
                threads: merged.threads,
                messages: merged.messages,
                accounts: s.accounts.map((a) =>
                  a.id === acc.id
                    ? { ...a, syncedThreadsCount: merged.syncedThreadsCount }
                    : a
                ),
              };
            });
            persistState(get());
          },
        });
      }
      set({ isSyncing: false });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        set({ isSyncing: false });
        return;
      }
      set({
        isSyncing: false,
        syncError: err instanceof Error ? err.message : 'Remote search failed',
      });
    }
  },
}));

export { clearPersistedState };
