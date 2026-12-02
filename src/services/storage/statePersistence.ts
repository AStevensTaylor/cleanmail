import {
  Account,
  AppSettings,
  EmailMessage,
  EmailThread,
  GmailFilter,
  GmailLabel,
  MailboxViewId,
  NotificationDecision,
  NotificationSettings,
  SenderAffinity,
} from '@/types/mail';
import { storageAdapter } from '@/services/storage/storageAdapter';
import {
  loadAccountTokens,
  saveAccountTokens,
} from '@/services/gmail/gmailAuth';
import { isSystemLabelId } from '@/services/labels/labelUtils';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_NOTIFICATION_SETTINGS,
} from '@/store/defaults';

export const LEGACY_V1_STORAGE_KEY = 'cleanmail_store_state_v1';
export const V2_META_KEY = 'cleanmail_state_v2_meta';
export const V2_THREADS_PREFIX = 'cleanmail_state_v2_threads_';
export const V2_MESSAGES_PREFIX = 'cleanmail_state_v2_messages_';

export const MAX_CHUNK_CHARS = 350_000;
export const MAX_INLINE_HTML_CHARS = 200_000;

const DEMO_ACCOUNT_IDS = new Set(['acc_personal', 'acc_work']);
const DEMO_FILTER_IDS = new Set([
  'flt_1',
  'flt_2',
  'flt_3',
  'flt_travel_sfo',
  'flt_receipts',
  'flt_eng_pr',
]);
const DEMO_VIP_EMAILS = new Set([
  'elena@northstar.dev',
  'elena.rostova@northstar.dev',
  'sam.rivera@gmail.com',
  'flightalerts@ba.com',
]);
const DEMO_BLOCKED_EMAILS = new Set([
  'spam-offers@deals-blast.example.com',
  'spammer@phish-offers.invalid',
]);

export interface PersistedMailState {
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
  dismissedCueIds?: string[];
  dismissedActionItemKeys?: string[];
}

interface PersistedMetaV2 {
  version: 2;
  threadChunkCount: number;
  messageChunkCount: number;
  accounts: Account[];
  activeAccountId: string;
  activeView: MailboxViewId;
  labels: GmailLabel[];
  filters: GmailFilter[];
  vipSenders: string[];
  blockedSenders: string[];
  affinities: Record<string, SenderAffinity>;
  notificationLog: NotificationDecision[];
  settings: AppSettings;
  notificationSettings: NotificationSettings;
  recentSearches: string[];
  dismissedCueIds?: string[];
  dismissedActionItemKeys?: string[];
}

function sanitizeMessageForDisk(msg: EmailMessage): EmailMessage {
  if (msg.bodyHtml && msg.bodyHtml.length > MAX_INLINE_HTML_CHARS) {
    return {
      ...msg,
      bodyHtml: undefined,
      bodyLoaded: false,
    };
  }
  return msg;
}

export function packRecordChunks<T>(
  record: Record<string, T>,
  maxChars = MAX_CHUNK_CHARS,
  transform?: (value: T) => T
): string[] {
  const entries = Object.entries(record);
  if (entries.length === 0) return [];

  const chunks: string[] = [];
  let currentEntries: string[] = [];
  let currentSize = 2; // {}

  for (const [key, rawVal] of entries) {
    const value = transform ? transform(rawVal) : rawVal;
    const entryStr = `${JSON.stringify(key)}:${JSON.stringify(value)}`;
    const nextAdded = currentEntries.length === 0 ? entryStr.length : entryStr.length + 1;

    if (currentEntries.length > 0 && currentSize + nextAdded > maxChars) {
      chunks.push(`{${currentEntries.join(',')}}`);
      currentEntries = [entryStr];
      currentSize = 2 + entryStr.length;
    } else {
      currentEntries.push(entryStr);
      currentSize += nextAdded;
    }
  }

  if (currentEntries.length > 0) {
    chunks.push(`{${currentEntries.join(',')}}`);
  }

  return chunks;
}

function stripAccountTokens(accounts: Account[]): Account[] {
  return accounts.map(({ accessToken: _a, refreshToken: _r, ...rest }) => ({
    ...rest,
    mode: 'oauth',
  }));
}

function isKnownActiveView(view: MailboxViewId, labels: GmailLabel[]): boolean {
  if (view === 'ALL_INBOXES' || view === 'PRIMARY' || isSystemLabelId(view)) {
    return true;
  }
  if (typeof view === 'string' && view.startsWith('virtual:')) {
    const prefix = view.slice('virtual:'.length);
    return labels.some(
      (l) => l.name === prefix || l.name.startsWith(`${prefix}/`)
    );
  }
  return labels.some((l) => l.id === view);
}

function isDemoEmailAddress(email: string): boolean {
  const lower = email.trim().toLowerCase();
  return (
    lower.endsWith('@northstar.dev') ||
    lower.endsWith('@example.com') ||
    lower === 'sam.rivera@gmail.com'
  );
}

export function stripLegacyDemoData(
  parsed: Partial<PersistedMailState>
): { state: PersistedMailState; removedDemoData: boolean } {
  const rawAccounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
  const demoAccountIds = new Set(DEMO_ACCOUNT_IDS);
  let removedDemoData = false;

  const realAccounts: Account[] = [];
  for (const acc of rawAccounts) {
    const mode = (acc as { mode?: string }).mode;
    if (mode === 'demo' || demoAccountIds.has(acc.id)) {
      demoAccountIds.add(acc.id);
      removedDemoData = true;
    } else {
      realAccounts.push({
        ...acc,
        mode: 'oauth',
      });
    }
  }

  const realAccountIds = new Set(realAccounts.map((a) => a.id));

  const cleanThreads: Record<string, EmailThread> = {};
  for (const [tid, thread] of Object.entries(parsed.threads ?? {})) {
    if (!thread) continue;
    if (demoAccountIds.has(thread.accountId) || !realAccountIds.has(thread.accountId)) {
      removedDemoData = true;
      continue;
    }
    cleanThreads[tid] = thread;
  }

  const cleanMessages: Record<string, EmailMessage> = {};
  for (const [mid, msg] of Object.entries(parsed.messages ?? {})) {
    if (!msg) continue;
    if (demoAccountIds.has(msg.accountId) || !realAccountIds.has(msg.accountId)) {
      removedDemoData = true;
      continue;
    }
    cleanMessages[mid] = msg;
  }

  const cleanLabels: GmailLabel[] = [];
  for (const lbl of parsed.labels ?? []) {
    if (!lbl) continue;
    if (demoAccountIds.has(lbl.accountId) || !realAccountIds.has(lbl.accountId)) {
      removedDemoData = true;
      continue;
    }
    cleanLabels.push(lbl);
  }

  const cleanNotificationLog: NotificationDecision[] = [];
  for (const dec of parsed.notificationLog ?? []) {
    if (!dec) continue;
    if (demoAccountIds.has(dec.accountId) || !realAccountIds.has(dec.accountId)) {
      removedDemoData = true;
      continue;
    }
    cleanNotificationLog.push(dec);
  }

  const cleanFilters: GmailFilter[] = [];
  for (const flt of parsed.filters ?? []) {
    if (!flt) continue;
    if (flt.accountId === 'ALL') {
      if (removedDemoData && DEMO_FILTER_IDS.has(flt.id)) {
        continue;
      }
      cleanFilters.push(flt);
      continue;
    }
    if (demoAccountIds.has(flt.accountId) || !realAccountIds.has(flt.accountId)) {
      removedDemoData = true;
      continue;
    }
    cleanFilters.push(flt);
  }

  let cleanVips = Array.isArray(parsed.vipSenders) ? [...parsed.vipSenders] : [];
  let cleanBlocked = Array.isArray(parsed.blockedSenders)
    ? [...parsed.blockedSenders]
    : [];
  let cleanAffinities = { ...(parsed.affinities ?? {}) };

  if (removedDemoData) {
    cleanVips = cleanVips.filter(
      (v) => !DEMO_VIP_EMAILS.has(v.trim().toLowerCase())
    );
    cleanBlocked = cleanBlocked.filter(
      (b) => !DEMO_BLOCKED_EMAILS.has(b.trim().toLowerCase())
    );

    const activeMessageSenders = new Set<string>();
    for (const msg of Object.values(cleanMessages)) {
      if (msg.from?.email) {
        activeMessageSenders.add(msg.from.email.trim().toLowerCase());
      }
      for (const rcpt of [...msg.to, ...msg.cc]) {
        if (rcpt?.email) {
          activeMessageSenders.add(rcpt.email.trim().toLowerCase());
        }
      }
    }

    const filteredAffinities: Record<string, SenderAffinity> = {};
    for (const [key, aff] of Object.entries(cleanAffinities)) {
      const lower = (aff?.email || key).trim().toLowerCase();
      if (isDemoEmailAddress(lower)) continue;
      if (activeMessageSenders.has(lower)) {
        filteredAffinities[key] = aff;
      }
    }
    cleanAffinities = filteredAffinities;
  }

  let nextActiveAccountId = 'ALL';
  if (parsed.activeAccountId === 'ALL') {
    nextActiveAccountId = 'ALL';
  } else if (
    parsed.activeAccountId &&
    realAccountIds.has(parsed.activeAccountId)
  ) {
    nextActiveAccountId = parsed.activeAccountId;
  } else if (realAccounts.length === 1) {
    nextActiveAccountId = realAccounts[0].id;
  }

  const rawView = parsed.activeView ?? 'PRIMARY';
  const nextActiveView = isKnownActiveView(rawView, cleanLabels)
    ? rawView
    : 'PRIMARY';

  return {
    removedDemoData,
    state: {
      accounts: realAccounts,
      activeAccountId: nextActiveAccountId,
      activeView: nextActiveView,
      labels: cleanLabels,
      threads: cleanThreads,
      messages: cleanMessages,
      filters: cleanFilters,
      vipSenders: cleanVips,
      blockedSenders: cleanBlocked,
      affinities: cleanAffinities,
      notificationLog: cleanNotificationLog.slice(0, 120),
      settings: { ...DEFAULT_APP_SETTINGS, ...(parsed.settings ?? {}) },
      notificationSettings: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(parsed.notificationSettings ?? {}),
      },
      recentSearches: Array.isArray(parsed.recentSearches)
        ? parsed.recentSearches.slice(0, 12)
        : [],
      dismissedCueIds: Array.isArray(parsed.dismissedCueIds)
        ? parsed.dismissedCueIds
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
            .slice(0, 500)
        : [],
      dismissedActionItemKeys: Array.isArray(parsed.dismissedActionItemKeys)
        ? parsed.dismissedActionItemKeys
            .filter((k): k is string => typeof k === 'string' && k.length > 0)
            .slice(0, 500)
        : [],
    },
  };
}

async function writeStateNow(state: PersistedMailState): Promise<void> {
  let prevThreadChunks = 0;
  let prevMessageChunks = 0;
  try {
    const existingMetaRaw = await storageAdapter.getItem(V2_META_KEY);
    if (existingMetaRaw) {
      const existingMeta = JSON.parse(existingMetaRaw) as Partial<PersistedMetaV2>;
      prevThreadChunks = existingMeta.threadChunkCount ?? 0;
      prevMessageChunks = existingMeta.messageChunkCount ?? 0;
    }
  } catch {
    // ignore malformed prior meta
  }

  const threadChunks = packRecordChunks(state.threads);
  const messageChunks = packRecordChunks(
    state.messages,
    MAX_CHUNK_CHARS,
    sanitizeMessageForDisk
  );

  for (let i = 0; i < threadChunks.length; i++) {
    await storageAdapter.setItem(`${V2_THREADS_PREFIX}${i}`, threadChunks[i]);
  }
  for (let i = 0; i < messageChunks.length; i++) {
    await storageAdapter.setItem(`${V2_MESSAGES_PREFIX}${i}`, messageChunks[i]);
  }

  const meta: PersistedMetaV2 = {
    version: 2,
    threadChunkCount: threadChunks.length,
    messageChunkCount: messageChunks.length,
    accounts: stripAccountTokens(state.accounts),
    activeAccountId: state.activeAccountId,
    activeView: state.activeView,
    labels: state.labels,
    filters: state.filters,
    vipSenders: state.vipSenders,
    blockedSenders: state.blockedSenders,
    affinities: state.affinities,
    notificationLog: state.notificationLog.slice(0, 120),
    settings: state.settings,
    notificationSettings: state.notificationSettings,
    recentSearches: state.recentSearches.slice(0, 12),
    dismissedCueIds: (state.dismissedCueIds ?? []).slice(0, 500),
    dismissedActionItemKeys: (state.dismissedActionItemKeys ?? []).slice(0, 500),
  };

  await storageAdapter.setItem(V2_META_KEY, JSON.stringify(meta));

  for (let i = threadChunks.length; i < prevThreadChunks; i++) {
    await storageAdapter.removeItem(`${V2_THREADS_PREFIX}${i}`);
  }
  for (let i = messageChunks.length; i < prevMessageChunks; i++) {
    await storageAdapter.removeItem(`${V2_MESSAGES_PREFIX}${i}`);
  }
}

let pendingSnapshot: PersistedMailState | null = null;
let activeWritePromise: Promise<void> | null = null;

async function drainWriteQueue(): Promise<void> {
  while (pendingSnapshot) {
    const next = pendingSnapshot;
    pendingSnapshot = null;
    await writeStateNow(next);
  }
}

export function enqueuePersistState(state: PersistedMailState): Promise<void> {
  pendingSnapshot = state;
  if (!activeWritePromise) {
    activeWritePromise = drainWriteQueue().finally(() => {
      activeWritePromise = null;
    });
  }
  return activeWritePromise;
}

export async function flushPersistedState(
  state?: PersistedMailState
): Promise<void> {
  if (state) {
    pendingSnapshot = state;
  }
  while (activeWritePromise || pendingSnapshot) {
    if (!activeWritePromise && pendingSnapshot) {
      activeWritePromise = drainWriteQueue().finally(() => {
        activeWritePromise = null;
      });
    }
    if (activeWritePromise) {
      await activeWritePromise;
    }
  }
}

export async function clearPersistedState(): Promise<void> {
  pendingSnapshot = null;
  if (activeWritePromise) {
    await activeWritePromise;
  }
  await storageAdapter.clearAll();
}

export async function loadPersistedState(): Promise<{
  state: PersistedMailState;
  migrated: boolean;
} | null> {
  const v2MetaRaw = await storageAdapter.getItem(V2_META_KEY);
  if (v2MetaRaw) {
    const meta = JSON.parse(v2MetaRaw) as PersistedMetaV2;
    const threads: Record<string, EmailThread> = {};
    const messages: Record<string, EmailMessage> = {};

    for (let i = 0; i < (meta.threadChunkCount ?? 0); i++) {
      const rawChunk = await storageAdapter.getItem(`${V2_THREADS_PREFIX}${i}`);
      if (!rawChunk) continue;
      try {
        Object.assign(threads, JSON.parse(rawChunk) as Record<string, EmailThread>);
      } catch {
        // skip corrupted chunk
      }
    }

    for (let i = 0; i < (meta.messageChunkCount ?? 0); i++) {
      const rawChunk = await storageAdapter.getItem(`${V2_MESSAGES_PREFIX}${i}`);
      if (!rawChunk) continue;
      try {
        Object.assign(
          messages,
          JSON.parse(rawChunk) as Record<string, EmailMessage>
        );
      } catch {
        // skip corrupted chunk
      }
    }

    const { state, removedDemoData } = stripLegacyDemoData({
      accounts: meta.accounts,
      activeAccountId: meta.activeAccountId,
      activeView: meta.activeView,
      labels: meta.labels,
      threads,
      messages,
      filters: meta.filters,
      vipSenders: meta.vipSenders,
      blockedSenders: meta.blockedSenders,
      affinities: meta.affinities,
      notificationLog: meta.notificationLog,
      settings: meta.settings,
      notificationSettings: meta.notificationSettings,
      recentSearches: meta.recentSearches,
      dismissedCueIds: meta.dismissedCueIds,
      dismissedActionItemKeys: meta.dismissedActionItemKeys,
    });

    if (removedDemoData) {
      await flushPersistedState(state);
    }

    return { state, migrated: removedDemoData };
  }

  const legacyRaw = await storageAdapter.getItem(LEGACY_V1_STORAGE_KEY);
  if (!legacyRaw) {
    return null;
  }

  const parsedLegacy = JSON.parse(legacyRaw) as Partial<PersistedMailState>;

  // Preserve any existing real OAuth tokens from v1 before stripping tokens into v2 meta
  for (const acc of parsedLegacy.accounts ?? []) {
    if (!acc || (acc as { mode?: string }).mode === 'demo' || DEMO_ACCOUNT_IDS.has(acc.id)) {
      continue;
    }
    if (acc.accessToken || acc.refreshToken) {
      const existing = await loadAccountTokens(acc.id);
      if (!existing?.accessToken && acc.accessToken) {
        await saveAccountTokens(acc.id, {
          accessToken: acc.accessToken,
          refreshToken: acc.refreshToken,
          expiresAt: acc.tokenExpiresAt,
        });
      }
    }
  }

  const { state } = stripLegacyDemoData(parsedLegacy);
  await flushPersistedState(state);
  await storageAdapter.removeItem(LEGACY_V1_STORAGE_KEY);

  return { state, migrated: true };
}
