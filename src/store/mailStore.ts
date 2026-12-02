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
  MailboxViewId,
  NotificationDecision,
  NotificationSettings,
  SearchFilterChips,
  SenderAffinity,
  UndoAction,
} from '@/types/mail';
import { storageAdapter } from '@/services/storage/storageAdapter';
import {
  createSeedDataset,
  DEFAULT_APP_SETTINGS,
  DEFAULT_NOTIFICATION_SETTINGS,
} from '@/services/storage/seedData';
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
import { SIMULATOR_PRESETS } from '@/services/notifications/simulatorPresets';
import { gmailApi } from '@/services/gmail/gmailApi';
import {
  loadAccountTokens,
  refreshGoogleAccessToken,
  runGoogleOAuthPkce,
  saveAccountTokens,
} from '@/services/gmail/gmailAuth';
import { getAvatarColor, GMAIL_LABEL_COLORS } from '@/theme/colors';

const STORAGE_KEY = 'cleanmail_store_state_v1';

interface PersistedState {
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
  settings: AppSettings;
  notificationSettings: NotificationSettings;
  recentSearches: string[];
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
  llamaDownloadProgress: Record<string, number>;
  isSyncing: boolean;
  syncError: string | null;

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

  ingestIncomingMessage: (
    message: EmailMessage,
    targetThreadId?: string
  ) => Promise<NotificationDecision>;
  simulateIncomingEmail: (presetId: string) => Promise<NotificationDecision | null>;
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
  syncActiveAccount: () => Promise<void>;
  resetDemoData: () => Promise<void>;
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

function persistState(state: MailStoreState) {
  const payload: PersistedState = {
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
    notificationLog: state.notificationLog.slice(0, 120),
    settings: state.settings,
    notificationSettings: state.notificationSettings,
    recentSearches: state.recentSearches.slice(0, 12),
  };
  void storageAdapter.setItem(STORAGE_KEY, JSON.stringify(payload));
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

async function getValidAccessToken(account: Account): Promise<string | null> {
  if (account.mode !== 'oauth') return null;
  let token = account.accessToken;
  const stored = await loadAccountTokens(account.id);
  if (stored?.accessToken) {
    token = stored.accessToken;
  }
  const expiresAt = stored?.expiresAt ?? account.tokenExpiresAt;
  const refresh = stored?.refreshToken ?? account.refreshToken;

  if (expiresAt && Date.now() >= expiresAt - 60_000 && refresh) {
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
      const token = await getValidAccessToken(account);
      if (!token) return;
      await fn(token, account);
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
  llamaDownloadProgress: {},
  isSyncing: false,
  syncError: null,

  async hydrate() {
    if (get().hydrated) return;
    try {
      const raw = await storageAdapter.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedState;
        const { threads: wokenThreads } = wakeExpiredSnoozes(parsed.threads ?? {});
        set({
          hydrated: true,
          accounts: parsed.accounts ?? [],
          activeAccountId: parsed.activeAccountId ?? 'ALL',
          activeView: parsed.activeView ?? 'PRIMARY',
          labels: parsed.labels ?? [],
          threads: wokenThreads,
          messages: parsed.messages ?? {},
          filters: parsed.filters ?? [],
          vipSenders: parsed.vipSenders ?? [],
          blockedSenders: parsed.blockedSenders ?? [],
          affinities: parsed.affinities ?? {},
          notificationLog: parsed.notificationLog ?? [],
          settings: { ...DEFAULT_APP_SETTINGS, ...(parsed.settings ?? {}) },
          notificationSettings: {
            ...DEFAULT_NOTIFICATION_SETTINGS,
            ...(parsed.notificationSettings ?? {}),
          },
          recentSearches: parsed.recentSearches ?? [],
        });
      } else {
        const seed = createSeedDataset();
        set({
          hydrated: true,
          accounts: seed.accounts,
          activeAccountId: 'ALL',
          activeView: 'PRIMARY',
          labels: seed.labels,
          threads: seed.threads,
          messages: seed.messages,
          filters: seed.filters,
          vipSenders: seed.vipSenders,
          blockedSenders: seed.blockedSenders,
          affinities: seed.affinities,
          notificationLog: seed.notificationLog,
          settings: seed.settings,
          notificationSettings: seed.notificationSettings,
        });
        persistState(get());
      }
    } catch {
      const seed = createSeedDataset();
      set({
        hydrated: true,
        accounts: seed.accounts,
        activeAccountId: 'ALL',
        activeView: 'PRIMARY',
        labels: seed.labels,
        threads: seed.threads,
        messages: seed.messages,
        filters: seed.filters,
        vipSenders: seed.vipSenders,
        blockedSenders: seed.blockedSenders,
        affinities: seed.affinities,
        notificationLog: seed.notificationLog,
        settings: seed.settings,
        notificationSettings: seed.notificationSettings,
      });
    }

    void configureNotifications();
    void registerBackgroundSyncTask();
    void get().refreshAICapabilities();
  },

  setActiveView(viewId) {
    set({ activeView: viewId, selectedThreadIds: [] });
    persistState(get());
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
    const patch = mutateThreads(state, [threadId], null, (thr, msgs) => {
      const addingCat = addLabelIds.find((id) => categoryIds.includes(id));
      const applyToSet = (existing: string[]) => {
        const setL = new Set(existing);
        for (const r of removeLabelIds) setL.delete(r);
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
        gmailApi.modifyThread(token, threadId, addLabelIds, removeLabelIds)
      );
    }
  },

  moveThreadsToLabel(threadIds, targetLabelId) {
    const state = get();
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
    const color =
      input.color ??
      GMAIL_LABEL_COLORS[get().labels.length % GMAIL_LABEL_COLORS.length];
    const newLabel: GmailLabel = {
      id: `lbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      accountId: input.accountId,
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

    runOAuthSync(input.accountId, get, set, async (token, account) => {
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

    return newLabel;
  },

  updateLabel(labelId, updates) {
    set((s) => ({
      labels: s.labels.map((l) =>
        l.id === labelId ? { ...l, ...updates } : l
      ),
    }));
    persistState(get());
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
    if (targetLabel) {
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
    const newFilter: GmailFilter = {
      id: `flt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      accountId: input.accountId,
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

    runOAuthSync(input.accountId, get, set, async (token, account) => {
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
    const targetFilter = get().filters.find((f) => f.id === filterId);
    set((s) => ({
      filters: s.filters.filter((f) => f.id !== filterId),
    }));
    persistState(get());
    if (targetFilter) {
      runOAuthSync(targetFilter.accountId, get, set, (token) =>
        gmailApi.deleteFilter(token, filterId)
      );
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
    const now = Date.now();
    const account =
      state.accounts.find((a) => a.id === draft.accountId) ?? state.accounts[0];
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
    const now = Date.now();
    const account =
      state.accounts.find((a) => a.id === draft.accountId) ?? state.accounts[0];
    const isScheduled = Boolean(draft.scheduledAt && draft.scheduledAt > now);
    const threadId = draft.threadId || `thr_sent_${now}`;
    const messageId = draft.draftMessageId || `msg_sent_${now}`;
    const to = parseEmailList(draft.to);
    const cc = parseEmailList(draft.cc);
    const bcc = parseEmailList(draft.bcc);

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
      attachments: draft.attachments,
      headers: {},
      sizeBytes: Math.max(256, draft.bodyText.length),
    };

    // If linked OAuth account and immediate send, send via Gmail API
    if (!isScheduled && account.mode === 'oauth') {
      const token = await getValidAccessToken(account);
      if (token) {
        const existingThread = state.threads[threadId];
        const prevMsg = existingThread?.messageIds.length
          ? state.messages[
              existingThread.messageIds[existingThread.messageIds.length - 1]
            ]
          : undefined;
        await gmailApi.sendMessage(token, {
          from: newMessage.from,
          to,
          cc,
          bcc,
          subject: newMessage.subject,
          bodyText: newMessage.bodyText,
          threadId: existingThread ? threadId : undefined,
          inReplyTo: prevMsg?.headers.messageId,
          references: prevMsg?.headers.references || prevMsg?.headers.messageId,
        });
      }
    }

    const nextAffinities = { ...state.affinities };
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

    const existingThread = state.threads[threadId];
    const nextMessages = { ...state.messages, [messageId]: newMessage };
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

    // Sending a reply clears DRAFT label on thread if no drafts remain
    if (!threadMsgs.some((m) => m.isDraft)) {
      synced.labelIds = synced.labelIds.filter((l) => l !== 'DRAFT');
    }

    set({
      messages: nextMessages,
      threads: { ...state.threads, [threadId]: synced },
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

  async ingestIncomingMessage(incomingMessage, targetThreadId) {
    const state = get();
    const account =
      state.accounts.find((a) => a.id === incomingMessage.accountId) ??
      state.accounts[0];

    // 1. Apply user filters & blocked sender rules
    const filterOutcome = evaluateFiltersForIncomingMessage(
      incomingMessage,
      state.filters,
      state.blockedSenders,
      state.labels
    );
    const processedMsg = filterOutcome.message;

    // 2. Extract Magic Cue entities locally on device
    const extractedCues = aiEngine.extractMagicCues(processedMsg);

    // 3. Insert into thread (or create new thread)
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
    const mergedCues = [
      ...extractedCues,
      ...baseThread.magicCues.filter((c) => !existingCueIds.has(c.id)),
    ];

    const nextThread = syncThreadFromMessages(
      {
        ...baseThread,
        participants,
        messageIds: threadMsgs.map((m) => m.id),
        magicCues: mergedCues,
      },
      threadMsgs
    );

    // 4. Smart Selective Notification evaluation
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

    // Record received engagement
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

  async simulateIncomingEmail(presetId) {
    const preset = SIMULATOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return null;
    const state = get();
    const targetAccount =
      state.accounts.find((a) => a.id === state.activeAccountId) ??
      state.accounts[0];
    const { message, targetThreadId } = preset.buildMessage(
      targetAccount.id,
      targetAccount.email,
      Date.now()
    );
    return get().ingestIncomingMessage(message, targetThreadId);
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
      historyId: profile.historyId,
      lastSyncedAt: Date.now(),
    };

    set((s) => ({
      accounts: [
        ...s.accounts.filter((a) => a.id !== accountId),
        newAccount,
      ],
      activeAccountId: accountId,
    }));
    persistState(get());
    await get().syncActiveAccount();
    return newAccount;
  },

  async syncActiveAccount() {
    const state = get();
    set({ isSyncing: true, syncError: null });
    try {
      const now = Date.now();
      // Wake any expired snoozes
      const woken = wakeExpiredSnoozes(state.threads, now);
      // Promote any due scheduled sends
      const dueScheduled = getDueScheduledMessages(state.messages, now);
      let nextThreads = woken.threads;
      let nextMessages = { ...state.messages };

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

      const targetAccounts =
        state.activeAccountId === 'ALL'
          ? state.accounts
          : state.accounts.filter((a) => a.id === state.activeAccountId);

      const oauthAccounts = targetAccounts.filter((a) => a.mode === 'oauth');
      let updatedLabels = [...state.labels];
      let updatedFilters = [...state.filters];

      for (const acc of oauthAccounts) {
        const token = await getValidAccessToken(acc);
        if (!token) continue;

        const [remoteLabels, remoteFilters, listRes] = await Promise.all([
          gmailApi.listLabels(token, acc.id),
          gmailApi.listFilters(token, acc.id).catch(() => []),
          gmailApi.listThreads(token, { maxResults: 25 }),
        ]);

        const userRemoteLabels = remoteLabels.filter((l) => l.type === 'user');
        updatedLabels = [
          ...updatedLabels.filter((l) => l.accountId !== acc.id),
          ...userRemoteLabels,
        ];
        if (remoteFilters.length > 0) {
          updatedFilters = [
            ...updatedFilters.filter((f) => f.accountId !== acc.id),
            ...remoteFilters,
          ];
        }

        const fetched = await Promise.all(
          listRes.threads.map((t) => gmailApi.getThread(token, acc.id, t.id))
        );

        const nextT = { ...nextThreads };
        for (const item of fetched) {
          const cues = item.messages.flatMap((m) =>
            aiEngine.extractMagicCues(m)
          );
          nextT[item.thread.id] = {
            ...item.thread,
            magicCues: cues,
          };
          for (const m of item.messages) {
            nextMessages[m.id] = m;
          }
        }
        nextThreads = nextT;
      }

      set((s) => ({
        threads: nextThreads,
        messages: nextMessages,
        labels: updatedLabels,
        filters: updatedFilters,
        accounts: s.accounts.map((a) => ({ ...a, lastSyncedAt: now })),
        isSyncing: false,
      }));
      persistState(get());
    } catch (err) {
      set({
        isSyncing: false,
        syncError: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  },

  async resetDemoData() {
    await storageAdapter.clearAll();
    const seed = createSeedDataset();
    set({
      hydrated: true,
      accounts: seed.accounts,
      activeAccountId: 'ALL',
      activeView: 'PRIMARY',
      labels: seed.labels,
      threads: seed.threads,
      messages: seed.messages,
      filters: seed.filters,
      vipSenders: seed.vipSenders,
      blockedSenders: seed.blockedSenders,
      affinities: seed.affinities,
      notificationLog: seed.notificationLog,
      activeBanner: null,
      settings: seed.settings,
      notificationSettings: seed.notificationSettings,
      searchQuery: '',
      searchChips: {},
      selectedThreadIds: [],
      undoAction: null,
      syncError: null,
    });
    persistState(get());
    void get().refreshAICapabilities();
  },
}));
