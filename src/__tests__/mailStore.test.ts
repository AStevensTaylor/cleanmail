import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPersistedState, useMailStore } from '@/store/mailStore';
import { storageAdapter } from '@/services/storage/storageAdapter';
import {
  LEGACY_V1_STORAGE_KEY,
  V2_META_KEY,
  V2_MESSAGES_PREFIX,
  V2_THREADS_PREFIX,
  flushPersistedState,
  loadPersistedState,
  packRecordChunks,
} from '@/services/storage/statePersistence';
import {
  loadAccountTokens,
  saveAccountTokens,
} from '@/services/gmail/gmailAuth';
import {
  configureGmailQuotaLimiter,
  resetGmailQuotaLimiter,
} from '@/services/gmail/gmailApi';
import { encodeBase64Url } from '@/services/gmail/mimeUtils';
import { createSeedDataset } from './fixtures/seedData';
import { SIMULATOR_PRESETS } from './fixtures/simulatorPresets';
import { DEFAULT_APP_SETTINGS, DEFAULT_NOTIFICATION_SETTINGS } from '@/store/defaults';
import { makeActionItemKey } from '@/services/ai/localHeuristicEngine';
import { Account, EmailThread } from '@/types/mail';

function resetStoreEmpty() {
  useMailStore.setState({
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
    notificationSettings: { ...DEFAULT_NOTIFICATION_SETTINGS, quietHoursEnabled: false },
    searchQuery: '',
    searchChips: {},
    searchSortOrder: 'newest',
    recentSearches: [],
    selectedThreadIds: [],
    expandedLabelPaths: {},
    undoAction: null,
    summarizingThreadIds: {},
    loadingBodyThreadIds: {},
    llamaDownloadProgress: {},
    isSyncing: false,
    syncError: null,
    syncProgress: null,
    viewPageTokens: {},
    dismissedCueIds: [],
    dismissedActionItemKeys: [],
  });
}

describe('mailStore without demo data & account lifecycle', () => {
  const realFetch = globalThis.fetch;

  beforeEach(async () => {
    resetGmailQuotaLimiter();
    configureGmailQuotaLimiter({
      sleepFn: async () => {},
      minForegroundIntervalMs: 0,
      minBackgroundIntervalMs: 0,
    });
    await clearPersistedState();
    resetStoreEmpty();
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ id: 'remote_id', threadId: 'remote_thr' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
  });

  afterEach(() => {
    resetGmailQuotaLimiter();
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('hydrates completely empty when no persisted state exists (zero demo data)', async () => {
    await useMailStore.getState().hydrate();
    const state = useMailStore.getState();

    expect(state.hydrated).toBe(true);
    expect(state.accounts).toEqual([]);
    expect(state.threads).toEqual({});
    expect(state.messages).toEqual({});
    expect(state.labels).toEqual([]);
    expect(state.filters).toEqual([]);
    expect(state.vipSenders).toEqual([]);
    expect(state.blockedSenders).toEqual([]);
    expect(state.notificationLog).toEqual([]);
  });

  it('migrates v1 state to v2, strips legacy demo data, and preserves real oauth accounts', async () => {
    const seed = createSeedDataset();
    const realAccount: Account = {
      id: 'acc_real_gmail_com',
      email: 'real@gmail.com',
      displayName: 'real',
      avatarColor: '#1A73E8',
      mode: 'oauth',
      accessToken: 'real-tok',
      refreshToken: 'real-ref',
      tokenExpiresAt: Date.now() + 3600_000,
      historyId: '999',
    };

    const realThread: EmailThread = {
      id: 'thr_real_1',
      accountId: realAccount.id,
      subject: 'Real Inbox Thread',
      snippet: 'Hello real user',
      lastMessageDate: Date.now(),
      messageIds: ['msg_real_1'],
      participants: [{ name: 'Alice', email: 'alice@company.com' }],
      labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isMuted: false,
      hasAttachments: false,
      magicCues: [],
      messageCount: 1,
    };

    const v1Payload = {
      accounts: [
        { ...seed.accounts[0], mode: 'demo' },
        { ...seed.accounts[1], mode: 'demo' },
        realAccount,
      ],
      activeAccountId: 'acc_personal',
      activeView: 'lbl_work_eng',
      labels: [
        ...seed.labels,
        {
          id: 'lbl_real_custom',
          accountId: realAccount.id,
          name: 'Receipts',
          type: 'user',
        },
      ],
      threads: {
        ...seed.threads,
        [realThread.id]: realThread,
      },
      messages: {
        ...seed.messages,
        msg_real_1: {
          id: 'msg_real_1',
          threadId: realThread.id,
          accountId: realAccount.id,
          from: { name: 'Alice', email: 'alice@company.com' },
          to: [{ name: 'Real', email: 'real@gmail.com' }],
          cc: [],
          bcc: [],
          subject: 'Real Inbox Thread',
          snippet: 'Hello real user',
          bodyText: 'Hello real user',
          date: Date.now(),
          labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
          isUnread: true,
          isStarred: false,
          isImportant: false,
          isDraft: false,
          isSent: false,
          attachments: [],
          headers: {},
          sizeBytes: 120,
        },
      },
      filters: [
        ...seed.filters,
        {
          id: 'flt_real_1',
          accountId: realAccount.id,
          enabled: true,
          criteria: { from: 'alice@company.com' },
          action: { markImportant: true },
          createdAt: Date.now(),
        },
      ],
      vipSenders: [...seed.vipSenders, 'ceo@company.com'],
      blockedSenders: [...seed.blockedSenders, 'bad@spam.org'],
      affinities: seed.affinities,
      notificationLog: seed.notificationLog,
      settings: seed.settings,
      notificationSettings: seed.notificationSettings,
      recentSearches: ['invoice'],
    };

    await storageAdapter.setItem(LEGACY_V1_STORAGE_KEY, JSON.stringify(v1Payload));
    await useMailStore.getState().hydrate();

    const state = useMailStore.getState();
    expect(state.accounts.map((a) => a.id)).toEqual([realAccount.id]);
    expect(state.activeAccountId).toBe(realAccount.id);
    expect(state.activeView).toBe('PRIMARY');
    expect(Object.keys(state.threads)).toEqual(['thr_real_1']);
    expect(Object.keys(state.messages)).toEqual(['msg_real_1']);
    expect(state.labels.map((l) => l.id)).toEqual(['lbl_real_custom']);
    expect(state.filters.map((f) => f.id)).toEqual(['flt_real_1']);
    expect(state.vipSenders).toEqual(['ceo@company.com']);
    expect(state.blockedSenders).toEqual(['bad@spam.org']);

    // v1 key deleted, v2 created, OAuth token preserved in SecureStore, tokens stripped from v2 meta
    expect(await storageAdapter.getItem(LEGACY_V1_STORAGE_KEY)).toBeNull();
    const v2MetaRaw = await storageAdapter.getItem(V2_META_KEY);
    expect(v2MetaRaw).not.toBeNull();
    const v2Meta = JSON.parse(v2MetaRaw!);
    expect(v2Meta.accounts[0].accessToken).toBeUndefined();
    expect(v2Meta.accounts[0].refreshToken).toBeUndefined();

    const migratedTok = await loadAccountTokens(realAccount.id);
    expect(migratedTok?.accessToken).toBe('real-tok');
    expect(migratedTok?.refreshToken).toBe('real-ref');
  });

  it('shards threads/messages across chunks and cleans up stale chunks', async () => {
    const sample: Record<string, EmailThread> = {};
    for (let i = 0; i < 12; i++) {
      sample[`thr_${i}`] = {
        id: `thr_${i}`,
        accountId: 'acc_1',
        subject: `Subject ${i}`,
        snippet: 'A'.repeat(200),
        lastMessageDate: 1000 + i,
        messageIds: [`msg_${i}`],
        participants: [{ name: 'User', email: 'u@example.org' }],
        labelIds: ['INBOX'],
        isUnread: true,
        isStarred: false,
        isImportant: false,
        isMuted: false,
        hasAttachments: false,
        magicCues: [],
        messageCount: 1,
      };
    }

    const smallChunks = packRecordChunks(sample, 600);
    expect(smallChunks.length).toBeGreaterThan(3);

    // Full persistence round-trip including oversized bodyHtml stripping
    await flushPersistedState({
      accounts: [{ id: 'acc_1', email: 'u@gmail.com', displayName: 'u', avatarColor: '#1A73E8', mode: 'oauth' }],
      activeAccountId: 'acc_1',
      activeView: 'PRIMARY',
      labels: [],
      threads: sample,
      messages: {
        msg_0: {
          id: 'msg_0',
          threadId: 'thr_0',
          accountId: 'acc_1',
          from: { name: 'Sender', email: 'sender@gmail.com' },
          to: [{ name: 'U', email: 'u@gmail.com' }],
          cc: [],
          bcc: [],
          subject: 'Big HTML',
          snippet: 'Big HTML body snippet',
          bodyText: 'Big HTML body',
          bodyHtml: `<p>${'x'.repeat(250_000)}</p>`,
          date: 1000,
          labelIds: ['INBOX'],
          isUnread: true,
          isStarred: false,
          isImportant: false,
          isDraft: false,
          isSent: false,
          bodyLoaded: true,
          attachments: [],
          headers: {},
          sizeBytes: 250_000,
        },
      },
      filters: [],
      vipSenders: [],
      blockedSenders: [],
      affinities: {},
      notificationLog: [],
      settings: DEFAULT_APP_SETTINGS,
      notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
      recentSearches: [],
    });

    const loaded = await loadPersistedState();
    expect(loaded).not.toBeNull();
    expect(Object.keys(loaded!.state.threads).length).toBe(12);
    expect(loaded!.state.messages['msg_0'].bodyHtml).toBeUndefined();
    expect(loaded!.state.messages['msg_0'].bodyLoaded).toBe(false);

    // Pre-populate an extra orphan chunk key and confirm shrinking clears it
    await storageAdapter.setItem(`${V2_THREADS_PREFIX}1`, '{"stale":true}');
    await storageAdapter.setItem(`${V2_MESSAGES_PREFIX}1`, '{"stale":true}');
    await storageAdapter.setItem(
      V2_META_KEY,
      JSON.stringify({
        ...JSON.parse((await storageAdapter.getItem(V2_META_KEY))!),
        threadChunkCount: 2,
        messageChunkCount: 2,
      })
    );
    await flushPersistedState({
      ...loaded!.state,
      threads: { thr_0: sample['thr_0'] },
      messages: {},
    });
    expect(await storageAdapter.getItem(`${V2_THREADS_PREFIX}1`)).toBeNull();
    expect(await storageAdapter.getItem(`${V2_MESSAGES_PREFIX}1`)).toBeNull();
  });

  it('archives/restores undo, snoozes, creates labels & filters, ingests notifications, and sends mail with real oauth accounts', async () => {
    const seed = createSeedDataset();
    await saveAccountTokens('acc_personal', {
      accessToken: 'tok-p',
      refreshToken: 'ref-p',
    });

    useMailStore.setState({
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
      notificationSettings: { ...seed.notificationSettings, quietHoursEnabled: false },
    });

    const targetId = 'thr_sam_pickup';
    expect(useMailStore.getState().threads[targetId].labelIds).toContain('INBOX');

    useMailStore.getState().archiveThreads([targetId]);
    expect(useMailStore.getState().threads[targetId].labelIds).not.toContain('INBOX');
    expect(useMailStore.getState().undoAction).not.toBeNull();

    useMailStore.getState().performUndo();
    expect(useMailStore.getState().threads[targetId].labelIds).toContain('INBOX');

    const futureTs = Date.now() + 3600_000;
    useMailStore.getState().snoozeThreads(['thr_dentist'], futureTs);
    expect(useMailStore.getState().threads['thr_dentist'].labelIds).toContain('SNOOZED');
    useMailStore.getState().unsnoozeThread('thr_dentist');
    expect(useMailStore.getState().threads['thr_dentist'].labelIds).toContain('INBOX');

    const newLbl = useMailStore.getState().createLabel({
      name: 'Shopping/Clothing',
      accountId: 'acc_personal',
    });
    const { affectedThreadsCount } = useMailStore.getState().createFilter({
      accountId: 'ALL',
      name: 'Auto-archive Everlane',
      criteria: { from: 'everlane.example.com' },
      action: { skipInbox: true, markAsRead: true, addLabelIds: [newLbl.id] },
      applyRetroactively: true,
    });
    expect(affectedThreadsCount).toBe(1);
    expect(useMailStore.getState().threads['thr_promo_1'].labelIds).toContain(newLbl.id);

    const promoPreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_flash_promo')!;
    const otpPreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_2fa_code')!;
    const promoBuilt = promoPreset.buildMessage('acc_personal', 'alex.morgan@gmail.com', Date.now());
    const otpBuilt = otpPreset.buildMessage('acc_personal', 'alex.morgan@gmail.com', Date.now() + 1);

    const promoDecision = await useMailStore.getState().ingestIncomingMessage(promoBuilt.message, promoBuilt.targetThreadId);
    expect(promoDecision.shouldNotify).toBe(false);
    expect(useMailStore.getState().activeBanner).toBeNull();

    const otpDecision = await useMailStore.getState().ingestIncomingMessage(otpBuilt.message, otpBuilt.targetThreadId);
    expect(otpDecision.shouldNotify).toBe(true);
    expect(otpDecision.priority).toBe('urgent');
    expect(useMailStore.getState().activeBanner?.id).toBe(otpDecision.id);

    const draftThreadId = useMailStore.getState().saveDraft({
      mode: 'new',
      accountId: 'acc_personal',
      to: ['friend@example.org'],
      cc: [],
      bcc: [],
      subject: 'Hello',
      bodyText: 'Testing draft -> send',
      attachments: [],
    });
    expect(useMailStore.getState().threads[draftThreadId].labelIds).toContain('DRAFT');

    const { threadId } = await useMailStore.getState().sendEmail({
      threadId: draftThreadId,
      draftMessageId: useMailStore.getState().threads[draftThreadId].messageIds[0],
      mode: 'draft',
      accountId: 'acc_personal',
      to: ['friend@example.org'],
      cc: [],
      bcc: [],
      subject: 'Hello',
      bodyText: 'Testing draft -> send',
      attachments: [],
    });
    expect(useMailStore.getState().threads[threadId].labelIds).toContain('SENT');
    expect(useMailStore.getState().threads[threadId].labelIds).not.toContain('DRAFT');
  });

  it('removeAccount clears tokens, purges threads/messages/labels/filters/logs, and updates active view & account', async () => {
    const seed = createSeedDataset();
    await saveAccountTokens('acc_work', { accessToken: 'tok-w', refreshToken: 'ref-w' });
    await saveAccountTokens('acc_personal', { accessToken: 'tok-p', refreshToken: 'ref-p' });

    useMailStore.setState({
      hydrated: true,
      accounts: seed.accounts,
      activeAccountId: 'acc_work',
      activeView: 'lbl_work_eng',
      labels: seed.labels,
      threads: seed.threads,
      messages: seed.messages,
      filters: seed.filters,
      notificationLog: seed.notificationLog,
      activeBanner: seed.notificationLog.find((n) => n.accountId === 'acc_work') ?? null,
    });

    await useMailStore.getState().removeAccount('acc_work');

    const afterOne = useMailStore.getState();
    expect(await loadAccountTokens('acc_work')).toBeNull();
    expect(await loadAccountTokens('acc_personal')).not.toBeNull();
    expect(afterOne.accounts.map((a) => a.id)).toEqual(['acc_personal']);
    expect(afterOne.activeAccountId).toBe('acc_personal');
    expect(afterOne.activeView).toBe('PRIMARY');
    expect(Object.values(afterOne.threads).every((t) => t.accountId === 'acc_personal')).toBe(true);
    expect(Object.values(afterOne.messages).every((m) => m.accountId === 'acc_personal')).toBe(true);
    expect(afterOne.labels.every((l) => l.accountId === 'acc_personal')).toBe(true);
    expect(afterOne.filters.every((f) => f.accountId !== 'acc_work')).toBe(true);
    expect(afterOne.notificationLog.every((n) => n.accountId === 'acc_personal')).toBe(true);
    expect(afterOne.activeBanner).toBeNull();

    await useMailStore.getState().removeAccount('acc_personal');
    const afterAll = useMailStore.getState();
    expect(await loadAccountTokens('acc_personal')).toBeNull();
    expect(afterAll.accounts).toEqual([]);
    expect(afterAll.activeAccountId).toBe('ALL');
    expect(afterAll.threads).toEqual({});
    expect(afterAll.messages).toEqual({});

    // Re-hydrating from storage confirms removal persisted cleanly
    resetStoreEmpty();
    await useMailStore.getState().hydrate();
    expect(useMailStore.getState().accounts).toEqual([]);
    expect(useMailStore.getState().threads).toEqual({});
  });

  it('dismissMagicCue and dismissActionItem persist across reloads and survive re-syncs without resurrecting', async () => {
    const accId = 'acc_cue_user_gmail_com';
    await saveAccountTokens(accId, { accessToken: 'tok-c', refreshToken: 'ref-c' });
    const now = Date.now();
    const acc: Account = {
      id: accId,
      email: 'cue.user@gmail.com',
      displayName: 'cue.user',
      avatarColor: '#1A73E8',
      mode: 'oauth',
      historyId: '100',
      fullSyncComplete: true,
    };

    useMailStore.setState({
      hydrated: true,
      accounts: [acc],
      activeAccountId: accId,
      activeView: 'PRIMARY',
      threads: {},
      messages: {},
    });

    const flightMsg = {
      id: 'msg_ba178',
      threadId: 'thr_ba178',
      accountId: accId,
      from: { name: 'British Airways', email: 'alerts@ba.com' },
      to: [{ name: 'Cue User', email: 'cue.user@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Your Flight BA 178 Confirmation',
      snippet: 'Flight BA 178 from LHR to JFK departs Gate B12. Booking ref: XYZ123',
      bodyText:
        'Your flight BA 178 from LHR to JFK departs Gate B12. Booking ref: XYZ123. Please check in online by tomorrow.',
      date: now,
      labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      bodyLoaded: false,
      attachments: [],
      headers: {},
      sizeBytes: 300,
    };

    await useMailStore.getState().ingestIncomingMessage(flightMsg, 'thr_ba178');
    const extracted = useMailStore.getState().threads['thr_ba178']?.magicCues ?? [];
    expect(extracted.length).toBeGreaterThan(0);
    const cueId = extracted[0].id;
    const actionKey = makeActionItemKey('thr_ba178', 'Please check in online by tomorrow');

    // Dismiss the cue and an action item
    useMailStore.getState().dismissMagicCue(cueId);
    useMailStore.getState().dismissActionItem(actionKey);

    expect(useMailStore.getState().threads['thr_ba178'].magicCues.some((c) => c.id === cueId)).toBe(false);
    expect(useMailStore.getState().dismissedCueIds).toContain(cueId);
    expect(useMailStore.getState().dismissedActionItemKeys).toContain(actionKey);

    await flushPersistedState();

    // Mock full-thread fetch & history sync for re-hydration + loadThreadBody re-sync
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/profile')) {
        return new Response(JSON.stringify({ emailAddress: acc.email, messagesTotal: 1, threadsTotal: 1, historyId: '100' }), { status: 200 });
      }
      if (url.endsWith('/labels')) {
        return new Response(JSON.stringify({ labels: [] }), { status: 200 });
      }
      if (url.endsWith('/settings/filters')) {
        return new Response(JSON.stringify({ filter: [] }), { status: 200 });
      }
      if (url.includes('/history')) {
        return new Response(JSON.stringify({ historyId: '100', history: [] }), { status: 200 });
      }
      if (url.includes('/threads/thr_ba178')) {
        return new Response(
          JSON.stringify({
            id: 'thr_ba178',
            historyId: '101',
            messages: [
              {
                id: 'msg_ba178',
                threadId: 'thr_ba178',
                labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
                snippet: flightMsg.snippet,
                internalDate: String(now),
                payload: {
                  mimeType: 'text/plain',
                  headers: [
                    { name: 'From', value: 'British Airways <alerts@ba.com>' },
                    { name: 'To', value: acc.email },
                    { name: 'Subject', value: flightMsg.subject },
                  ],
                  body: { data: encodeBase64Url(flightMsg.bodyText) },
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    // Reload from persisted v2 state
    resetStoreEmpty();
    await useMailStore.getState().hydrate();
    expect(useMailStore.getState().dismissedCueIds).toContain(cueId);
    expect(useMailStore.getState().dismissedActionItemKeys).toContain(actionKey);
    expect(useMailStore.getState().threads['thr_ba178'].magicCues.some((c) => c.id === cueId)).toBe(false);

    // Re-sync thread body and re-ingest same message -> dismissed cue must NOT resurrect
    await useMailStore.getState().loadThreadBody('thr_ba178');
    expect(useMailStore.getState().threads['thr_ba178'].magicCues.some((c) => c.id === cueId)).toBe(false);

    await useMailStore.getState().ingestIncomingMessage(flightMsg, 'thr_ba178');
    expect(useMailStore.getState().threads['thr_ba178'].magicCues.some((c) => c.id === cueId)).toBe(false);

    // Restoring dismissed cues brings the extracted cue back immediately
    useMailStore.getState().restoreDismissedCues();
    expect(useMailStore.getState().dismissedCueIds).toEqual([]);
    expect(useMailStore.getState().dismissedActionItemKeys).toEqual([]);
    expect(useMailStore.getState().threads['thr_ba178'].magicCues.some((c) => c.id === cueId)).toBe(true);
  });
});
