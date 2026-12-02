import { describe, expect, it } from 'vitest';
import {
  applyFilterAction,
  applyFilterRetroactively,
  evaluateFiltersForIncomingMessage,
  matchesFilterCriteria,
} from '@/services/filters/filterEngine';
import { createSeedDataset } from '@/services/storage/seedData';
import { EmailMessage, GmailFilter } from '@/types/mail';

describe('filterEngine', () => {
  const now = 1_796_218_469_000;
  const seed = createSeedDataset(now);

  it('matches criteria for from, subject, query, negatedQuery, hasAttachment, and size', () => {
    const msg = seed.messages['msg_ba_1'];
    expect(
      matchesFilterCriteria(
        msg,
        {
          from: 'bookings@ba.com',
          subject: 'Flight Confirmation',
          hasAttachment: true,
          size: 50_000,
          sizeComparison: 'larger',
        },
        seed.labels
      )
    ).toBe(true);

    expect(
      matchesFilterCriteria(
        msg,
        {
          from: 'bookings@ba.com',
          negatedQuery: 'XK7P9M',
        },
        seed.labels
      )
    ).toBe(false);
  });

  it('applies skipInbox, markAsRead, star, markImportant, label, category, neverSpam, deleteIt', () => {
    const base: EmailMessage = { ...seed.messages['msg_promo_1'] };
    const { message: updated, notifyOverride } = applyFilterAction(base, {
      skipInbox: true,
      markAsRead: true,
      star: true,
      markImportant: true,
      addLabelIds: ['lbl_finance_receipts'],
      category: 'CATEGORY_UPDATES',
      neverSpam: true,
      notifyOverride: 'never',
    });

    expect(updated.labelIds).not.toContain('INBOX');
    expect(updated.labelIds).not.toContain('UNREAD');
    expect(updated.labelIds).not.toContain('CATEGORY_PROMOTIONS');
    expect(updated.labelIds).toContain('CATEGORY_UPDATES');
    expect(updated.labelIds).toContain('STARRED');
    expect(updated.labelIds).toContain('IMPORTANT');
    expect(updated.labelIds).toContain('lbl_finance_receipts');
    expect(updated.isUnread).toBe(false);
    expect(updated.isStarred).toBe(true);
    expect(updated.isImportant).toBe(true);
    expect(notifyOverride).toBe('never');
  });

  it('auto-routes blocked senders to SPAM and forces notifyOverride=never', () => {
    const incoming: EmailMessage = {
      ...seed.messages['msg_sam_1'],
      id: 'msg_blocked_test',
      from: { name: 'Bad Actor', email: 'spammer@phish-offers.invalid' },
    };
    const res = evaluateFiltersForIncomingMessage(
      incoming,
      seed.filters,
      seed.blockedSenders,
      seed.labels
    );
    expect(res.wasBlocked).toBe(true);
    expect(res.notifyOverride).toBe('never');
    expect(res.message.labelIds).toContain('SPAM');
    expect(res.message.labelIds).not.toContain('INBOX');
    expect(res.message.isUnread).toBe(false);
  });

  it('retroactively applies a filter across matching existing conversations', () => {
    const newFilter: GmailFilter = {
      id: 'flt_retro_test',
      accountId: 'ALL',
      enabled: true,
      criteria: { from: 'everlane.example.com' },
      action: { skipInbox: true, markAsRead: true, addLabelIds: ['lbl_finance_receipts'] },
      createdAt: now,
    };

    const res = applyFilterRetroactively(
      seed.threads,
      seed.messages,
      newFilter,
      seed.labels
    );
    expect(res.affectedThreadsCount).toBe(1);
    const updatedThread = res.threads['thr_promo_1'];
    expect(updatedThread.labelIds).not.toContain('INBOX');
    expect(updatedThread.isUnread).toBe(false);
    expect(updatedThread.labelIds).toContain('lbl_finance_receipts');
  });
});
