import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPersistedState, useMailStore } from '@/store/mailStore';
import { saveAccountTokens } from '@/services/gmail/gmailAuth';
import {
  encodeBase64Url,
} from '@/services/gmail/mimeUtils';
import {
  mapGmailMessageResource,
  mapGmailThreadResource,
} from '@/services/gmail/gmailApi';
import { threadMatchesMailboxView } from '@/services/labels/labelUtils';
import { DEFAULT_APP_SETTINGS, DEFAULT_NOTIFICATION_SETTINGS } from '@/store/defaults';
import { Account } from '@/types/mail';

function makeGmailThreadPayload(opts: {
  id: string;
  historyId?: string;
  subject: string;
  snippet: string;
  bodyText?: string;
  labelIds: string[];
  from?: string;
  dateMs?: number;
}) {
  const dateMs = opts.dateMs ?? 1_796_218_000_000;
  return {
    id: opts.id,
    historyId: opts.historyId ?? `h_${opts.id}`,
    messages: [
      {
        id: `m_${opts.id}`,
        threadId: opts.id,
        historyId: opts.historyId ?? `h_${opts.id}`,
        labelIds: opts.labelIds,
        snippet: opts.snippet,
        internalDate: String(dateMs),
        sizeEstimate: 1024,
        payload: {
          mimeType: 'text/plain',
          headers: [
            { name: 'From', value: opts.from ?? 'Alice <alice@example.org>' },
            { name: 'To', value: 'me@gmail.com' },
            { name: 'Subject', value: opts.subject },
          ],
          body: opts.bodyText
            ? { data: encodeBase64Url(opts.bodyText) }
            : undefined,
        },
      },
    ],
  };
}

describe('Gmail sync, Primary mailbox matching & pagination', () => {
  const realFetch = globalThis.fetch;
  const testAccount: Account = {
    id: 'acc_me_gmail_com',
    email: 'me@gmail.com',
    displayName: 'me',
    avatarColor: '#1A73E8',
    mode: 'oauth',
    fullSyncComplete: false,
  };

  beforeEach(async () => {
    await clearPersistedState();
    await saveAccountTokens(testAccount.id, {
      accessToken: 'tok-valid',
      refreshToken: 'ref-valid',
    });
    useMailStore.setState({
      hydrated: true,
      accounts: [testAccount],
      activeAccountId: testAccount.id,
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
      isSyncing: false,
      syncError: null,
      syncProgress: null,
      viewPageTokens: {},
    });
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
  });

  it('decodes snippet HTML entities and ignores a single trashed draft inside a live INBOX thread', () => {
    const mappedMsg = mapGmailMessageResource(
      {
        id: 'm1',
        threadId: 't1',
        labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
        snippet: 'Don&#39;t forget &amp; bring &quot;tickets&quot; &#x27;now&#x27;',
        internalDate: '1796218000000',
        payload: { mimeType: 'text/plain', headers: [] },
      },
      testAccount.id,
      false
    );
    expect(mappedMsg.snippet).toBe(`Don't forget & bring "tickets" 'now'`);
    expect(mappedMsg.bodyLoaded).toBe(false);

    const mappedThread = mapGmailThreadResource(
      {
        id: 't_mixed',
        historyId: '777',
        messages: [
          {
            id: 'm_live',
            threadId: 't_mixed',
            labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
            snippet: 'Real message',
            internalDate: '1796218000000',
            payload: { headers: [{ name: 'Subject', value: 'Project update' }] },
          },
          {
            id: 'm_archived_update',
            threadId: 't_mixed',
            labelIds: ['CATEGORY_UPDATES'],
            snippet: 'Archived notification',
            internalDate: '1796217000000',
            payload: { headers: [] },
          },
          {
            id: 'm_trashed_draft',
            threadId: 't_mixed',
            labelIds: ['TRASH', 'DRAFT'],
            snippet: 'Discarded draft',
            internalDate: '1796219000000',
            payload: { headers: [] },
          },
        ],
      },
      testAccount.id,
      true
    );

    expect(mappedThread.thread.labelIds).toContain('INBOX');
    expect(mappedThread.thread.labelIds).toContain('CATEGORY_PERSONAL');
    expect(mappedThread.thread.labelIds).not.toContain('TRASH');
    expect(mappedThread.thread.labelIds).not.toContain('CATEGORY_UPDATES');
    expect(mappedThread.thread.historyId).toBe('777');
    expect(
      threadMatchesMailboxView(
        mappedThread.thread,
        'PRIMARY',
        DEFAULT_APP_SETTINGS
      )
    ).toBe(true);
  });

  it('populates PRIMARY even when the newest All Mail threads are Promotions/Archived, and completes paginated full sync', async () => {
    const promoStubs = Array.from({ length: 30 }, (_, i) => ({
      id: `promo_${i}`,
      historyId: `hp_${i}`,
    }));
    const primaryStub = { id: 'pri_1', historyId: 'hpri_1' };
    const spamStub = { id: 'spam_1', historyId: 'hspam_1' };

    const getThreadCalls: Array<{ id: string; format: string }> = [];
    let rateLimitedOnce = false;

    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/profile')) {
        return new Response(
          JSON.stringify({
            emailAddress: 'me@gmail.com',
            messagesTotal: 35,
            threadsTotal: 32,
            historyId: '2000',
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/labels')) {
        return new Response(JSON.stringify({ labels: [] }), { status: 200 });
      }
      if (url.endsWith('/settings/filters')) {
        return new Response(JSON.stringify({ filter: [] }), { status: 200 });
      }
      if (url.includes('/threads?')) {
        const parsed = new URL(url);
        const labelIds = parsed.searchParams.getAll('labelIds');
        const pageToken = parsed.searchParams.get('pageToken');
        const includeSpamTrash = parsed.searchParams.get('includeSpamTrash') === 'true';

        if (labelIds.includes('CATEGORY_PERSONAL')) {
          return new Response(JSON.stringify({ threads: [primaryStub] }), { status: 200 });
        }
        if (labelIds.includes('INBOX')) {
          return new Response(
            JSON.stringify({ threads: [primaryStub, promoStubs[0]] }),
            { status: 200 }
          );
        }
        if (includeSpamTrash && !pageToken) {
          return new Response(
            JSON.stringify({
              threads: promoStubs.slice(0, 25),
              nextPageToken: 'page_2',
            }),
            { status: 200 }
          );
        }
        if (includeSpamTrash && pageToken === 'page_2') {
          return new Response(
            JSON.stringify({
              threads: [...promoStubs.slice(25), primaryStub, spamStub],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ threads: [] }), { status: 200 });
      }
      if (url.includes('/threads/')) {
        const m = url.match(/\/threads\/([^?]+)\?(.+)$/);
        const tid = decodeURIComponent(m![1]);
        const qs = new URLSearchParams(m![2]);
        const fmt = qs.get('format') || 'full';
        getThreadCalls.push({ id: tid, format: fmt });

        // Simulate transient HTTP 429 on first fetch of pri_1 to verify retry recovery
        if (tid === 'pri_1' && !rateLimitedOnce) {
          rateLimitedOnce = true;
          return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
            status: 429,
            headers: { 'Retry-After': '0' },
          });
        }

        if (tid === 'pri_1') {
          return new Response(
            JSON.stringify(
              makeGmailThreadPayload({
                id: 'pri_1',
                historyId: 'hpri_1',
                subject: 'Important Person Email',
                snippet: 'Hey, are we still on for coffee?',
                bodyText: 'Hey, are we still on for coffee tomorrow?',
                labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
              })
            ),
            { status: 200 }
          );
        }
        if (tid === 'spam_1') {
          return new Response(
            JSON.stringify(
              makeGmailThreadPayload({
                id: 'spam_1',
                historyId: 'hspam_1',
                subject: 'Spam message',
                snippet: 'Buy now',
                labelIds: ['SPAM'],
              })
            ),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify(
            makeGmailThreadPayload({
              id: tid,
              historyId: `hp_${tid.replace('promo_', '')}`,
              subject: `Promo ${tid}`,
              snippet: 'Sale today',
              labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'],
            })
          ),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    await useMailStore.getState().syncActiveAccount();

    // Wait briefly for the non-blocking background full sync loop to paginate page_2
    await vi.waitFor(
      () => {
        const acc = useMailStore.getState().accounts[0];
        expect(acc?.fullSyncComplete).toBe(true);
      },
      { timeout: 5000 }
    );

    const state = useMailStore.getState();
    const priThread = state.threads['pri_1'];
    expect(priThread).toBeDefined();
    expect(
      threadMatchesMailboxView(priThread, 'PRIMARY', state.settings, state.labels)
    ).toBe(true);
    expect(state.threads['spam_1']?.labelIds).toContain('SPAM');
    expect(Object.keys(state.threads).length).toBe(32);
    expect(state.accounts[0].historyId).toBe('2000');

    // Second sync with unchanged historyId should not re-fetch pri_1 or spam_1
    const countBeforeSecondSync = getThreadCalls.length;
    await useMailStore.getState().syncActiveAccount();
    const priRefetches = getThreadCalls
      .slice(countBeforeSecondSync)
      .filter((c) => c.id === 'pri_1');
    expect(priRefetches).toEqual([]);
  });

  it('upgrades bodyLoaded: false thread via loadThreadBody and passes includeSpamTrash for SPAM/TRASH views', async () => {
    useMailStore.setState({
      threads: {
        thr_meta: {
          id: 'thr_meta',
          accountId: testAccount.id,
          historyId: '10',
          subject: 'Historical thread',
          snippet: 'Metadata snippet',
          lastMessageDate: 1_796_000_000_000,
          messageIds: ['m_meta'],
          participants: [{ name: 'Bob', email: 'bob@example.org' }],
          labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
          isUnread: false,
          isStarred: false,
          isImportant: false,
          isMuted: false,
          hasAttachments: false,
          magicCues: [],
          messageCount: 1,
        },
      },
      messages: {
        m_meta: {
          id: 'm_meta',
          threadId: 'thr_meta',
          accountId: testAccount.id,
          from: { name: 'Bob', email: 'bob@example.org' },
          to: [{ name: 'Me', email: 'me@gmail.com' }],
          cc: [],
          bcc: [],
          subject: 'Historical thread',
          snippet: 'Metadata snippet',
          bodyText: 'Metadata snippet',
          date: 1_796_000_000_000,
          labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
          isUnread: false,
          isStarred: false,
          isImportant: false,
          isDraft: false,
          isSent: false,
          bodyLoaded: false,
          attachments: [],
          headers: {},
          sizeBytes: 512,
        },
      },
    });

    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/threads/thr_meta?format=full')) {
        return new Response(
          JSON.stringify(
            makeGmailThreadPayload({
              id: 'thr_meta',
              historyId: '10',
              subject: 'Historical thread',
              snippet: 'Metadata snippet',
              bodyText: 'Full loaded email body with flight UA 101',
              labelIds: ['INBOX', 'CATEGORY_PERSONAL'],
            })
          ),
          { status: 200 }
        );
      }
      if (url.includes('/threads?')) {
        return new Response(JSON.stringify({ threads: [] }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    await useMailStore.getState().loadThreadBody('thr_meta');
    const upgradedMsg = useMailStore.getState().messages['m_thr_meta'] ??
      useMailStore.getState().messages[useMailStore.getState().threads['thr_meta'].messageIds[0]];
    expect(upgradedMsg.bodyLoaded).toBe(true);
    expect(upgradedMsg.bodyText).toContain('Full loaded email body');

    await useMailStore.getState().syncMailboxView('SPAM');
    await useMailStore.getState().syncMailboxView('TRASH');
    expect(
      requestedUrls.some(
        (u) => u.includes('includeSpamTrash=true') && u.includes('labelIds=SPAM')
      )
    ).toBe(true);
    expect(
      requestedUrls.some(
        (u) => u.includes('includeSpamTrash=true') && u.includes('labelIds=TRASH')
      )
    ).toBe(true);
  });

  it('handles incremental listHistory updates and removes threads deleted on Gmail (404)', async () => {
    useMailStore.setState({
      accounts: [{ ...testAccount, historyId: '500', fullSyncComplete: true }],
      threads: {
        thr_deleted: {
          id: 'thr_deleted',
          accountId: testAccount.id,
          historyId: '500',
          subject: 'To delete',
          snippet: 'Gone soon',
          lastMessageDate: 1000,
          messageIds: ['m_del'],
          participants: [{ name: 'A', email: 'a@example.org' }],
          labelIds: ['INBOX'],
          isUnread: false,
          isStarred: false,
          isImportant: false,
          isMuted: false,
          hasAttachments: false,
          magicCues: [],
          messageCount: 1,
        },
      },
      messages: {
        m_del: {
          id: 'm_del',
          threadId: 'thr_deleted',
          accountId: testAccount.id,
          from: { name: 'A', email: 'a@example.org' },
          to: [{ name: 'Me', email: 'me@gmail.com' }],
          cc: [],
          bcc: [],
          subject: 'To delete',
          snippet: 'Gone soon',
          bodyText: 'Gone soon',
          date: 1000,
          labelIds: ['INBOX'],
          isUnread: false,
          isStarred: false,
          isImportant: false,
          isDraft: false,
          isSent: false,
          bodyLoaded: true,
          attachments: [],
          headers: {},
          sizeBytes: 100,
        },
      },
    });

    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/profile')) {
        return new Response(
          JSON.stringify({
            emailAddress: 'me@gmail.com',
            messagesTotal: 1,
            threadsTotal: 1,
            historyId: '600',
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/labels')) {
        return new Response(JSON.stringify({ labels: [] }), { status: 200 });
      }
      if (url.endsWith('/settings/filters')) {
        return new Response(JSON.stringify({ filter: [] }), { status: 200 });
      }
      if (url.includes('/history?startHistoryId=500')) {
        return new Response(
          JSON.stringify({
            historyId: '600',
            history: [
              {
                id: '510',
                messagesDeleted: [{ message: { id: 'm_del', threadId: 'thr_deleted' } }],
                messagesAdded: [{ message: { id: 'm_new', threadId: 'thr_new' } }],
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/threads/thr_deleted')) {
        return new Response(JSON.stringify({ error: { message: 'Not Found' } }), {
          status: 404,
        });
      }
      if (url.includes('/threads/thr_new')) {
        return new Response(
          JSON.stringify(
            makeGmailThreadPayload({
              id: 'thr_new',
              historyId: '600',
              subject: 'Fresh Arrival',
              snippet: 'Just landed',
              bodyText: 'Just landed via history sync',
              labelIds: ['INBOX', 'CATEGORY_PERSONAL', 'UNREAD'],
            })
          ),
          { status: 200 }
        );
      }
      if (url.includes('/threads?')) {
        return new Response(JSON.stringify({ threads: [] }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    await useMailStore.getState().syncActiveAccount();
    const state = useMailStore.getState();
    expect(state.threads['thr_deleted']).toBeUndefined();
    expect(state.messages['m_del']).toBeUndefined();
    expect(state.threads['thr_new']?.subject).toBe('Fresh Arrival');
    expect(state.accounts[0].historyId).toBe('600');
  });
});
