import { describe, expect, it } from 'vitest';
import {
  buildLabelTree,
  computeUnreadCounts,
  getThreadsForMailbox,
  wakeExpiredSnoozes,
} from '@/services/labels/labelUtils';
import { createSeedDataset } from '@/services/storage/seedData';

describe('labelUtils', () => {
  const now = 1_796_218_469_000;
  const seed = createSeedDataset(now);
  const allThreads = Object.values(seed.threads);

  it('builds hierarchical nested label trees with rolled-up unread counts', () => {
    const counts = computeUnreadCounts(
      allThreads,
      'ALL',
      seed.settings,
      seed.labels
    );
    const tree = buildLabelTree(seed.labels, counts);
    const workNode = tree.find((n) => n.fullPath === 'Work');
    expect(workNode).toBeDefined();
    expect(workNode!.children.map((c) => c.fullPath)).toEqual([
      'Work/Engineering',
      'Work/Recruiting',
    ]);
    // Work/Engineering (3 unread: arch, pd, social_gh) + Work/Recruiting (1 unread) = 4
    expect(workNode!.totalUnread).toBe(4);
  });

  it('filters Primary vs Category tabs accurately and always sorts newest-first', () => {
    const primary = getThreadsForMailbox(
      allThreads,
      'PRIMARY',
      'ALL',
      seed.settings,
      seed.labels
    );
    expect(primary.every((t) => !t.labelIds.includes('CATEGORY_PROMOTIONS'))).toBe(
      true
    );
    expect(primary.every((t) => !t.labelIds.includes('CATEGORY_SOCIAL'))).toBe(
      true
    );
    expect(primary.every((t) => !t.labelIds.includes('TRASH'))).toBe(true);
    expect(primary.every((t) => !t.labelIds.includes('SPAM'))).toBe(true);
    for (let i = 1; i < primary.length; i++) {
      expect(primary[i - 1].lastMessageDate).toBeGreaterThanOrEqual(
        primary[i].lastMessageDate
      );
    }

    const promos = getThreadsForMailbox(
      allThreads,
      'CATEGORY_PROMOTIONS',
      'ALL',
      seed.settings,
      seed.labels
    );
    expect(promos.length).toBe(4);
    for (let i = 1; i < promos.length; i++) {
      expect(promos[i - 1].lastMessageDate).toBeGreaterThanOrEqual(
        promos[i].lastMessageDate
      );
    }
  });

  it('handles All Inboxes vs single-account filtering', () => {
    const personalPrimary = getThreadsForMailbox(
      allThreads,
      'PRIMARY',
      'acc_personal',
      seed.settings,
      seed.labels
    );
    expect(personalPrimary.every((t) => t.accountId === 'acc_personal')).toBe(
      true
    );

    const allInboxes = getThreadsForMailbox(
      allThreads,
      'ALL_INBOXES',
      'acc_personal',
      seed.settings,
      seed.labels
    );
    expect(allInboxes.some((t) => t.accountId === 'acc_work')).toBe(true);
  });

  it('wakes expired snoozed threads back into INBOX + UNREAD', () => {
    const futureNow = now + 24 * 3600_000;
    const { threads: woken, wokenIds } = wakeExpiredSnoozes(
      seed.threads,
      futureNow
    );
    expect(wokenIds).toContain('thr_snoozed_tax');
    const tax = woken['thr_snoozed_tax'];
    expect(tax.snoozedUntil).toBeUndefined();
    expect(tax.labelIds).toContain('INBOX');
    expect(tax.labelIds).toContain('UNREAD');
    expect(tax.labelIds).not.toContain('SNOOZED');
    expect(tax.isUnread).toBe(true);
  });
});
