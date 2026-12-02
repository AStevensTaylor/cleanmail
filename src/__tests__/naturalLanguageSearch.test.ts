import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectContactHints,
  gmailQueryToFilterCriteria,
  looksLikeNaturalLanguage,
  parseNaturalLanguageFilterLocally,
  parseNaturalLanguageSearchLocally,
} from '@/services/ai/naturalLanguageSearch';
import { aiEngine } from '@/services/ai/aiEngine';
import { nativeAIProviders } from '@/services/ai/nativeProviders';
import { searchThreadsChronologically } from '@/services/search/gmailQueryParser';
import { createSeedDataset } from './fixtures/seedData';

describe('naturalLanguageSearch & filter builder', () => {
  const now = 1_796_218_469_000;
  const seed = createSeedDataset(now);
  const allThreads = Object.values(seed.threads);
  const contacts = collectContactHints(allThreads);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects natural language queries while ignoring explicit Gmail operator syntax', () => {
    expect(looksLikeNaturalLanguage('unread pdfs from sarah last month')).toBe(true);
    expect(looksLikeNaturalLanguage('emails from github without promotions')).toBe(true);
    expect(looksLikeNaturalLanguage('flights')).toBe(false);
    expect(looksLikeNaturalLanguage('from:sarah@acme.com is:unread')).toBe(false);
    expect(looksLikeNaturalLanguage('has:attachment filename:pdf')).toBe(false);
  });

  it('translates natural-language searches with contact resolution & executes against mail search', () => {
    const res = parseNaturalLanguageSearchLocally(
      'unread PDFs from Elena last week not promotions',
      {
        labels: seed.labels,
        contacts,
        now,
      }
    );

    expect(res.gmailQuery).toContain('from:elena@northstar.dev');
    expect(res.gmailQuery).toContain('is:unread');
    expect(res.gmailQuery).toContain('has:attachment');
    expect(res.gmailQuery).toContain('filename:pdf');
    expect(res.gmailQuery).toContain('newer_than:7d');
    expect(res.gmailQuery).toContain('-category:promotions');

    const matches = searchThreadsChronologically(
      allThreads,
      seed.messages,
      res.gmailQuery,
      seed.labels,
      { now }
    );
    expect(matches.map((t) => t.id)).toEqual(['thr_arch_review']);
  });

  it('handles relative/calendar dates, file sizes, mailboxes, and custom labels', () => {
    const dateAndSize = parseNaturalLanguageSearchLocally(
      'emails larger than 5mb older than 6 months in sent',
      { labels: seed.labels, contacts, now }
    );
    expect(dateAndSize.gmailQuery).toContain('larger:5MB');
    expect(dateAndSize.gmailQuery).toContain('older_than:6m');
    expect(dateAndSize.gmailQuery).toContain('in:sent');

    const customLbl = parseNaturalLanguageSearchLocally(
      'starred messages in Work/Engineering',
      { labels: seed.labels, contacts, now }
    );
    expect(customLbl.gmailQuery).toContain('is:starred');
    expect(customLbl.gmailQuery).toContain('label:Work/Engineering');

    const yest = parseNaturalLanguageSearchLocally(
      'important emails from yesterday',
      { labels: seed.labels, contacts, now }
    );
    expect(yest.gmailQuery).toContain('is:important');
    expect(yest.gmailQuery).toMatch(/after:\d{4}-\d{2}-\d{2}/);
    expect(yest.gmailQuery).toMatch(/before:\d{4}-\d{2}-\d{2}/);
  });

  it('builds structured Gmail filter criteria & actions from plain English', () => {
    const substack = parseNaturalLanguageFilterLocally(
      'Skip inbox, mark as read, and label anything from @substack.com as Reading',
      { labels: seed.labels, contacts, now }
    );
    expect(substack.criteria.from).toBe('@substack.com');
    expect(substack.action.skipInbox).toBe(true);
    expect(substack.action.markAsRead).toBe(true);
    expect(substack.suggestedNewLabelName).toBe('Reading');

    const receipts = parseNaturalLanguageFilterLocally(
      'Label Stripe receipts as Finance/Receipts and never send to spam',
      { labels: seed.labels, contacts, now }
    );
    expect(receipts.action.addLabelIds).toEqual(['lbl_finance_receipts']);
    expect(receipts.action.neverSpam).toBe(true);
    expect(receipts.criteria.query).toContain('Stripe');

    const deleteRule = parseNaturalLanguageFilterLocally(
      'Delete emails from spam@bad.com',
      { labels: seed.labels, contacts, now }
    );
    expect(deleteRule.criteria.from).toBe('spam@bad.com');
    expect(deleteRule.action.deleteIt).toBe(true);

    const notifyRule = parseNaturalLanguageFilterLocally(
      'Always notify for emails from Elena and star them',
      { labels: seed.labels, contacts, now }
    );
    expect(notifyRule.criteria.from).toBe('elena@northstar.dev');
    expect(notifyRule.action.notifyOverride).toBe('always');
    expect(notifyRule.action.star).toBe(true);
  });

  it('converts Gmail query strings into FilterCriteria cleanly', () => {
    const criteria = gmailQueryToFilterCriteria(
      'from:alice@acme.com subject:"Q4 Budget" has:attachment -draft invoice'
    );
    expect(criteria).toEqual({
      from: 'alice@acme.com',
      subject: 'Q4 Budget',
      hasAttachment: true,
      negatedQuery: 'draft',
      query: 'invoice',
    });
  });

  it('uses on-device AI JSON output when available and falls back cleanly on invalid JSON', async () => {
    vi.spyOn(nativeAIProviders, 'probeCapabilities').mockResolvedValue({
      activeProvider: 'android',
      preferredProvider: 'auto',
      appleAvailable: false,
      androidAvailable: true,
      llamaAvailable: false,
      llamaDownloadedModels: [],
      platform: 'android',
    });

    vi.spyOn(nativeAIProviders, 'generateWithNativeProvider')
      .mockResolvedValueOnce({
        provider: 'android',
        text: '```json\n{"gmailQuery":"from:sam.rivera@gmail.com has:attachment newer_than:14d","explanation":"Attachments from Sam (last 2 weeks)"}\n```',
      })
      .mockResolvedValueOnce({
        provider: 'android',
        text: JSON.stringify({
          name: 'Reading Substack',
          criteria: { from: '@substack.com' },
          action: { skipInbox: true, markAsRead: true, labelName: 'Reading' },
          explanation: 'Match from @substack.com -> Archive & Reading',
        }),
      })
      .mockResolvedValueOnce({
        provider: 'android',
        text: 'not valid json at all',
      });

    const aiSearchRes = await aiEngine.parseNaturalLanguageSearch(
      'attachments from sam past 2 weeks',
      { labels: seed.labels, contacts, now },
      { preferredProvider: 'auto' }
    );
    expect(aiSearchRes.provider).toBe('android');
    expect(aiSearchRes.usedAI).toBe(true);
    expect(aiSearchRes.gmailQuery).toBe(
      'from:sam.rivera@gmail.com has:attachment newer_than:14d'
    );

    const aiFilterRes = await aiEngine.parseNaturalLanguageFilter(
      'archive newsletters from substack and label as Reading',
      { labels: seed.labels, contacts, now },
      { preferredProvider: 'auto' }
    );
    expect(aiFilterRes.provider).toBe('android');
    expect(aiFilterRes.criteria.from).toBe('@substack.com');
    expect(aiFilterRes.action.skipInbox).toBe(true);
    expect(aiFilterRes.suggestedNewLabelName).toBe('Reading');

    const fallbackSearchRes = await aiEngine.parseNaturalLanguageSearch(
      'unread from Elena',
      { labels: seed.labels, contacts, now },
      { preferredProvider: 'auto' }
    );
    expect(fallbackSearchRes.provider).toBe('heuristic');
    expect(fallbackSearchRes.usedAI).toBe(false);
    expect(fallbackSearchRes.gmailQuery).toContain('from:elena@northstar.dev');
    expect(fallbackSearchRes.gmailQuery).toContain('is:unread');
  });
});
