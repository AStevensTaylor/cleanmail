import { describe, expect, it } from 'vitest';
import {
  buildCarrierTrackingUrl,
  extractMagicCuesLocally,
  findCrossEmailMagicCues,
  generateSmartRepliesLocally,
  polishDraftLocally,
  resolveMagicCueAction,
  summarizeThreadLocally,
} from '@/services/ai/localHeuristicEngine';
import { aiEngine } from '@/services/ai/aiEngine';
import { createSeedDataset } from './fixtures/seedData';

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

  it('does not pull package or travel cues into verification code emails and deduplicates duplicate tracking numbers', () => {
    const pixivMsg = {
      ...seed.messages['msg_otp_1'],
      id: 'msg_pixiv_otp',
      threadId: 'thr_pixiv_otp',
      from: { name: 'pixiv', email: 'no-reply@accounts.pixiv.net' },
      subject: '[pixiv] Enter this verification code to log in',
      bodyText:
        'A verification code was requested for pixiv login. Enter this verification code 713155 to log in.',
    };

    const pixivCues = extractMagicCuesLocally(pixivMsg);
    expect(pixivCues.some((c) => c.type === 'otp' && c.copyValue === '713155')).toBe(
      true
    );

    const royalMailOlderMsg = {
      ...seed.messages['msg_fedex_1'],
      id: 'msg_rm_1',
      threadId: 'thr_rm_1',
      date: now - 10_000,
      from: { name: 'Travelling Man UK', email: 'dispatch@travellingman.com' },
      subject: 'Your order is out for delivery',
      bodyText:
        'Royal Mail tracking number: FP149460742GB is out for delivery today.',
    };
    const royalMailNewerMsg = {
      ...seed.messages['msg_fedex_1'],
      id: 'msg_rm_2',
      threadId: 'thr_rm_2',
      date: now,
      from: { name: 'Travelling Man UK', email: 'dispatch@travellingman.com' },
      subject: 'Your order was delivered',
      bodyText: 'Royal Mail tracking number: FP149460742GB has been delivered.',
    };

    const basePkgThread = seed.threads[seed.messages['msg_fedex_1'].threadId];
    const threadsWithPackages = [
      ...allThreads,
      {
        ...basePkgThread,
        id: 'thr_rm_1',
        magicCues: extractMagicCuesLocally(royalMailOlderMsg),
      },
      {
        ...basePkgThread,
        id: 'thr_rm_2',
        magicCues: extractMagicCuesLocally(royalMailNewerMsg),
      },
    ];

    // Verification code email must not trigger unrelated package/flight suggestions
    const otpCrossSuggestions = findCrossEmailMagicCues(
      `${pixivMsg.subject}\n${pixivMsg.bodyText}`,
      pixivMsg.threadId,
      threadsWithPackages
    );
    expect(otpCrossSuggestions).toEqual([]);

    // Explicit tracking query returns at most one suggestion per tracking number (the newest one)
    const trackingSuggestions = findCrossEmailMagicCues(
      'Can you share my Royal Mail package tracking status?',
      'thr_other',
      threadsWithPackages
    );
    const matchingRm = trackingSuggestions.filter(
      (s) => s.entity.confirmationCode === 'FP149460742GB'
    );
    expect(matchingRm).toHaveLength(1);
    expect(matchingRm[0].entity.statusBadge?.toLowerCase()).toBe('delivered');
  });

  it('extracts clickable package tracking URLs from HTML anchors and falls back to carrier tracking links cleanly', () => {
    const htmlPkgMsg = {
      ...seed.messages['msg_fedex_1'],
      id: 'msg_rm_html',
      threadId: 'thr_rm_html',
      from: { name: 'Travelling Man UK', email: 'dispatch@travellingman.com' },
      subject: 'Your order is out for delivery',
      bodyText:
        'Your Royal Mail parcel is out for delivery today. Tracking number: FP149460742GB.',
      bodyHtml: `
        <div>
          <a href="https://example.com/unsubscribe">Unsubscribe</a>
          <a href="https://www.royalmail.com/track-your-item?trackNumber=FP149460742GB&amp;ref=email">Track your parcel</a>
        </div>
      `,
    };

    const htmlCues = extractMagicCuesLocally(htmlPkgMsg);
    const pkgCue = htmlCues.find((c) => c.type === 'package')!;
    expect(pkgCue.actionUrl).toBe(
      'https://www.royalmail.com/track-your-item?trackNumber=FP149460742GB&ref=email'
    );
    expect(pkgCue.actionLabel).toBe('Track package');
    expect(resolveMagicCueAction(pkgCue)?.url).toBe(pkgCue.actionUrl);

    // Carrier tracking URL fallback across major carriers
    expect(buildCarrierTrackingUrl('Royal Mail', 'FP149460742GB')).toContain(
      'royalmail.com/track-your-item'
    );
    expect(buildCarrierTrackingUrl('FedEx', 'FX-794812093412')).toContain(
      'fedex.com/fedextrack'
    );
    expect(buildCarrierTrackingUrl('UPS', '1Z999AA10123456784')).toContain(
      'ups.com/track'
    );
    expect(buildCarrierTrackingUrl('USPS', '9400111899223344')).toContain(
      'tools.usps.com/go/TrackConfirmAction'
    );
    expect(buildCarrierTrackingUrl('DHL', '1234567890')).toContain(
      'dhl.com'
    );
    expect(buildCarrierTrackingUrl('DPD', '15501234567890')).toContain(
      'track.dpd.co.uk'
    );
    expect(buildCarrierTrackingUrl('Evri', 'H0123456789')).toContain(
      'evri.com/track-a-parcel'
    );

    // Retroactive resolution for already-cached v1.0.5 cue lacking actionUrl
    const legacyCachedCue = {
      ...pkgCue,
      actionUrl: undefined,
      actionLabel: undefined,
    };
    const resolvedLegacy = resolveMagicCueAction(legacyCachedCue);
    expect(resolvedLegacy?.label).toBe('Track package');
    expect(resolvedLegacy?.url).toBe(
      'https://www.royalmail.com/track-your-item#/tracking-results/FP149460742GB'
    );

    // Meeting / Flight / Bill action URL extraction
    const meetingMsg = {
      ...seed.messages['msg_dentist_1'],
      id: 'msg_meet',
      threadId: 'thr_meet',
      subject: 'Team Sync Tomorrow',
      bodyText: 'Meeting on Tue, Dec 8 at 10:00 AM via https://meet.google.com/abc-defg-hij',
    };
    const meetingCue = extractMagicCuesLocally(meetingMsg).find(
      (c) => c.type === 'event'
    )!;
    expect(meetingCue.actionUrl).toBe('https://meet.google.com/abc-defg-hij');
    expect(meetingCue.actionLabel).toBe('Join meeting');

    const flightHtmlMsg = {
      ...seed.messages['msg_ba_1'],
      id: 'msg_flight_url',
      bodyHtml:
        '<a href="https://www.britishairways.com/travel/managebooking/public/en_gb?ref=XK7P9M">Manage booking</a>',
    };
    const flightCue = extractMagicCuesLocally(flightHtmlMsg).find(
      (c) => c.type === 'flight'
    )!;
    expect(flightCue.actionUrl).toContain('managebooking');
    expect(flightCue.actionLabel).toBe('Manage flight');

    const billHtmlMsg = {
      ...seed.messages['msg_aws_1'],
      id: 'msg_bill_url',
      bodyHtml:
        '<a href="https://console.aws.amazon.com/billing/home#/bills">View invoice</a>',
    };
    const billCue = extractMagicCuesLocally(billHtmlMsg).find(
      (c) => c.type === 'bill'
    )!;
    expect(billCue.actionUrl).toContain('billing');
    expect(billCue.actionLabel).toBe('View invoice');
  });
});
