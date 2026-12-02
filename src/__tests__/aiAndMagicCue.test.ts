import { describe, expect, it } from 'vitest';
import {
  extractMagicCuesLocally,
  findCrossEmailMagicCues,
  generateSmartRepliesLocally,
  polishDraftLocally,
  summarizeThreadLocally,
} from '@/services/ai/localHeuristicEngine';
import { aiEngine } from '@/services/ai/aiEngine';
import { createSeedDataset } from '@/services/storage/seedData';

describe('on-device AI & Magic Cue engine', () => {
  const now = 1_796_218_469_000;
  const seed = createSeedDataset(now);
  const allThreads = Object.values(seed.threads);

  it('summarizes multi-message thread with TL;DR, bullets, and action items', () => {
    const thread = seed.threads['thr_arch_review'];
    const msgs = thread.messageIds.map((id) => seed.messages[id]);
    const summary = summarizeThreadLocally(thread, msgs);

    expect(summary.provider).toBe('heuristic');
    expect(summary.tldr.length).toBeGreaterThan(10);
    expect(summary.bullets.length).toBeGreaterThanOrEqual(2);
    expect(summary.actionItems.length).toBeGreaterThanOrEqual(1);
    expect(summary.sentiment).toBe('action-needed');
  });

  it('extracts flight, hotel, package, OTP, bill, and event Magic Cues', () => {
    const flightCues = extractMagicCuesLocally(seed.messages['msg_ba_1']);
    expect(flightCues.some((c) => c.type === 'flight' && c.confirmationCode === 'XK7P9M')).toBe(
      true
    );

    const hotelCues = extractMagicCuesLocally(seed.messages['msg_hotel_1']);
    expect(hotelCues.some((c) => c.type === 'hotel' && c.confirmationCode === 'HK-88412')).toBe(
      true
    );

    const pkgCues = extractMagicCuesLocally(seed.messages['msg_fedex_1']);
    expect(
      pkgCues.some(
        (c) =>
          c.type === 'package' &&
          c.confirmationCode === 'FX-794812093412' &&
          c.isUrgent === true
      )
    ).toBe(true);

    const otpCues = extractMagicCuesLocally(seed.messages['msg_otp_1']);
    expect(
      otpCues.some((c) => c.type === 'otp' && c.copyValue === '482910')
    ).toBe(true);

    const billCues = extractMagicCuesLocally(seed.messages['msg_aws_1']);
    expect(billCues.some((c) => c.type === 'bill' && c.amount === '$184.50')).toBe(
      true
    );

    const eventCues = extractMagicCuesLocally(seed.messages['msg_dentist_1']);
    expect(eventCues.some((c) => c.type === 'event')).toBe(true);
  });

  it('matches cross-email Magic Cues (Sam question surfaces BA 285 + Hotel Kabuki, never OTP)', () => {
    const samMsg = seed.messages['msg_sam_1'];
    const suggestions = findCrossEmailMagicCues(
      `${samMsg.subject}\n${samMsg.bodyText}`,
      'thr_sam_pickup',
      allThreads
    );

    const types = suggestions.map((s) => s.entity.type);
    expect(types).toContain('flight');
    expect(types).toContain('hotel');
    expect(types).not.toContain('otp');

    const flightSug = suggestions.find((s) => s.entity.type === 'flight')!;
    expect(flightSug.insertText).toContain('BA 285');
    expect(flightSug.insertText).toContain('XK7P9M');

    const hotelSug = suggestions.find((s) => s.entity.type === 'hotel')!;
    expect(hotelSug.insertText).toContain('Hotel Kabuki');
    expect(hotelSug.insertText).toContain('HK-88412');

    // Smart replies incorporate Magic Cue context automatically
    const replies = generateSmartRepliesLocally(
      seed.threads['thr_sam_pickup'],
      [samMsg],
      suggestions
    );
    expect(replies[0]).toContain('BA 285');
    expect(replies[0]).toContain('Hotel Kabuki');
  });

  it('provides deterministic fallback through OnDeviceAIEngine when native LLMs are absent', async () => {
    const thread = seed.threads['thr_arch_review'];
    const msgs = thread.messageIds.map((id) => seed.messages[id]);
    const summary = await aiEngine.summarizeThread(thread, msgs, {
      preferredProvider: 'auto',
    });
    expect(summary.provider).toBe('heuristic');
    expect(summary.bullets.length).toBeGreaterThan(0);

    const polished = await aiEngine.polishDraft(
      'hey can you check this asap',
      'professional'
    );
    expect(polished).toContain('at your earliest convenience');
    expect(polished).toContain('Best regards');
  });

  it('polishes drafts cleanly for concise and friendly tones', () => {
    const friendly = polishDraftLocally('I will send the report today.', 'friendly');
    expect(friendly).toContain('Hi there!');
    expect(friendly).toContain('Thanks so much!');
  });
});
