import { describe, expect, it } from 'vitest';
import {
  buildQueryFromChips,
  parseGmailQuery,
  searchThreadsChronologically,
} from '@/services/search/gmailQueryParser';
import { createSeedDataset } from '@/services/storage/seedData';

describe('gmailQueryParser', () => {
  const now = 1_796_218_469_000;
  const seed = createSeedDataset(now);
  const threads = Object.values(seed.threads);

  it('supports from:, to:, cc:, subject:, label:, category:, is:, has:, filename:', () => {
    const byFrom = searchThreadsChronologically(
      threads,
      seed.messages,
      'from:sam.rivera@gmail.com',
      seed.labels,
      { now }
    );
    expect(byFrom.map((t) => t.id)).toEqual(['thr_sam_pickup']);

    const byLabel = searchThreadsChronologically(
      threads,
      seed.messages,
      'label:Work/Engineering',
      seed.labels,
      { now }
    );
    expect(byLabel.some((t) => t.id === 'thr_arch_review')).toBe(true);
    expect(byLabel.some((t) => t.id === 'thr_pagerduty')).toBe(true);

    const byCat = searchThreadsChronologically(
      threads,
      seed.messages,
      'category:promotions is:unread',
      seed.labels,
      { now }
    );
    expect(byCat.every((t) => t.labelIds.includes('CATEGORY_PROMOTIONS'))).toBe(true);
    expect(byCat.every((t) => t.isUnread)).toBe(true);

    const byFilename = searchThreadsChronologically(
      threads,
      seed.messages,
      'has:attachment filename:BA285',
      seed.labels,
      { now }
    );
    expect(byFilename.map((t) => t.id)).toEqual(['thr_ba_flight']);

    const byCue = searchThreadsChronologically(
      threads,
      seed.messages,
      'has:cue',
      seed.labels,
      { now }
    );
    expect(byCue.some((t) => t.id === 'thr_ba_flight')).toBe(true);
    expect(byCue.some((t) => t.id === 'thr_github_otp')).toBe(true);
  });

  it('supports negation, quoted phrases, OR, and {brace} OR-groups', () => {
    const orRes = searchThreadsChronologically(
      threads,
      seed.messages,
      'from:ba.com OR from:hotelkabuki.com',
      seed.labels,
      { now }
    );
    expect(orRes.map((t) => t.id)).toEqual([
      'thr_ba_flight',
      'thr_hotel_kabuki',
    ]);

    const braceRes = searchThreadsChronologically(
      threads,
      seed.messages,
      '{BA285 "Hotel Kabuki"} -from:sam.rivera',
      seed.labels,
      { now }
    );
    expect(braceRes.map((t) => t.id)).toContain('thr_hotel_kabuki');
    expect(braceRes.map((t) => t.id)).not.toContain('thr_sam_pickup');
  });

  it('supports relative and absolute date filters and size filters', () => {
    const recent = searchThreadsChronologically(
      threads,
      seed.messages,
      'newer_than:2d',
      seed.labels,
      { now }
    );
    expect(recent.every((t) => t.lastMessageDate >= now - 2 * 86_400_000)).toBe(
      true
    );

    const older = searchThreadsChronologically(
      threads,
      seed.messages,
      'older_than:7d',
      seed.labels,
      { now }
    );
    expect(older.map((t) => t.id)).toContain('thr_archived_lease');

    const larger = searchThreadsChronologically(
      threads,
      seed.messages,
      'larger:500K',
      seed.labels,
      { now }
    );
    expect(larger.map((t) => t.id)).toContain('thr_archived_lease');

    const smaller = searchThreadsChronologically(
      threads,
      seed.messages,
      'smaller:2K',
      seed.labels,
      { now }
    );
    expect(smaller.every((t) => t.id !== 'thr_archived_lease')).toBe(true);
  });

  it('excludes Trash and Spam by default unless in:anywhere / in:trash / in:spam is specified', () => {
    const defaultCrypto = searchThreadsChronologically(
      threads,
      seed.messages,
      'crypto',
      seed.labels,
      { now }
    );
    expect(defaultCrypto).toHaveLength(0);

    const anywhereCrypto = searchThreadsChronologically(
      threads,
      seed.messages,
      'crypto in:anywhere',
      seed.labels,
      { now }
    );
    expect(anywhereCrypto.map((t) => t.id)).toEqual(['thr_spam_1']);

    const trashRes = searchThreadsChronologically(
      threads,
      seed.messages,
      'in:trash October',
      seed.labels,
      { now }
    );
    expect(trashRes.map((t) => t.id)).toEqual(['thr_trash_1']);
  });

  it('ALWAYS returns results in strict chronological order (newest first, never relevance)', () => {
    // Older lease email contains "2026" multiple times, newer emails are still sorted strictly by lastMessageDate
    const resNewest = searchThreadsChronologically(
      threads,
      seed.messages,
      'SFO OR AWS OR Architecture',
      seed.labels,
      { sortOrder: 'newest', now }
    );
    for (let i = 1; i < resNewest.length; i++) {
      expect(resNewest[i - 1].lastMessageDate).toBeGreaterThanOrEqual(
        resNewest[i].lastMessageDate
      );
    }

    const resOldest = searchThreadsChronologically(
      threads,
      seed.messages,
      'SFO OR AWS OR Architecture',
      seed.labels,
      { sortOrder: 'oldest', now }
    );
    for (let i = 1; i < resOldest.length; i++) {
      expect(resOldest[i - 1].lastMessageDate).toBeLessThanOrEqual(
        resOldest[i].lastMessageDate
      );
    }
  });

  it('builds combined queries from interactive SearchFilterChips', () => {
    const q = buildQueryFromChips('flight', {
      from: 'British Airways',
      hasAttachment: true,
      isUnread: true,
      dateRange: '7d',
      hasCue: true,
    });
    expect(q).toContain('flight');
    expect(q).toContain('from:"British Airways"');
    expect(q).toContain('has:attachment');
    expect(q).toContain('is:unread');
    expect(q).toContain('newer_than:7d');
    expect(q).toContain('has:cue');
    expect(parseGmailQuery(q).raw).toBe(q);
  });
});
