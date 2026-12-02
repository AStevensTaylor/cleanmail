import { describe, expect, it } from 'vitest';
import {
  computeAffinityDelta,
  evaluateEmailNotification,
  isWithinQuietHours,
  updateSenderAffinityFromFeedback,
} from '@/services/notifications/smartNotificationEngine';
import { SIMULATOR_PRESETS } from '@/services/notifications/simulatorPresets';
import { createSeedDataset } from '@/services/storage/seedData';
import { extractMagicCuesLocally } from '@/services/ai/localHeuristicEngine';

describe('smartNotificationEngine', () => {
  // 14:00 local time so quietHours (22:30-07:00) isn't active unless tested explicitly
  const daytimeDate = new Date(2026, 11, 2, 14, 0, 0, 0).getTime();
  const seed = createSeedDataset(daytimeDate);

  const daytimeSettings = {
    ...seed.notificationSettings,
    quietHoursEnabled: false,
  };

  it('silences promotions and bulk newsletters while notifying urgent and direct mail', () => {
    const flightPreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_flight_gate')!;
    const otpPreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_2fa_code')!;
    const teammatePreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_teammate_reply')!;
    const promoPreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_flash_promo')!;
    const newsletterPreset = SIMULATOR_PRESETS.find((p) => p.id === 'sim_newsletter')!;

    const evalPreset = (
      preset: typeof flightPreset,
      accountId: string,
      accountEmail: string
    ) => {
      const built = preset.buildMessage(accountId, accountEmail, daytimeDate);
      const cues = extractMagicCuesLocally(built.message);
      const existingThr = built.targetThreadId
        ? seed.threads[built.targetThreadId]
        : undefined;
      return evaluateEmailNotification(built.message, existingThr, {
        accountEmail,
        settings: daytimeSettings,
        vipSenders: seed.vipSenders,
        blockedSenders: seed.blockedSenders,
        affinities: seed.affinities,
        labels: seed.labels,
        magicCues: cues,
        userParticipatedInThread: built.targetThreadId === 'thr_arch_review',
        now: daytimeDate,
      });
    };

    const flightRes = evalPreset(flightPreset, 'acc_personal', 'alex.morgan@gmail.com');
    expect(flightRes.shouldNotify).toBe(true);
    expect(flightRes.priority).toBe('urgent');

    const otpRes = evalPreset(otpPreset, 'acc_work', 'alex@northstar.dev');
    expect(otpRes.shouldNotify).toBe(true);
    expect(otpRes.priority).toBe('urgent');

    const teamRes = evalPreset(teammatePreset, 'acc_work', 'alex@northstar.dev');
    expect(teamRes.shouldNotify).toBe(true);
    expect(teamRes.score).toBeGreaterThanOrEqual(70);

    const promoRes = evalPreset(promoPreset, 'acc_personal', 'alex.morgan@gmail.com');
    expect(promoRes.shouldNotify).toBe(false);
    expect(promoRes.priority).toBe('silent');

    const newsRes = evalPreset(newsletterPreset, 'acc_personal', 'alex.morgan@gmail.com');
    expect(newsRes.shouldNotify).toBe(false);
  });

  it('respects muted threads and blocked senders', () => {
    const baseMsg = { ...seed.messages['msg_sam_1'], isUnread: true };
    const mutedThread = { ...seed.threads['thr_sam_pickup'], isMuted: true };

    const mutedRes = evaluateEmailNotification(baseMsg, mutedThread, {
      accountEmail: 'alex.morgan@gmail.com',
      settings: daytimeSettings,
      vipSenders: seed.vipSenders,
      blockedSenders: seed.blockedSenders,
      affinities: seed.affinities,
      labels: seed.labels,
      now: daytimeDate,
    });
    expect(mutedRes.shouldNotify).toBe(false);

    const blockedMsg = {
      ...baseMsg,
      from: { name: 'Blocked', email: 'spammer@phish-offers.invalid' },
    };
    const blockedRes = evaluateEmailNotification(blockedMsg, undefined, {
      accountEmail: 'alex.morgan@gmail.com',
      settings: daytimeSettings,
      vipSenders: [],
      blockedSenders: seed.blockedSenders,
      affinities: {},
      labels: seed.labels,
      now: daytimeDate,
    });
    expect(blockedRes.shouldNotify).toBe(false);
  });

  it('enforces overnight Quiet Hours while allowing VIP / Urgent breakthroughs', () => {
    const lateNight = new Date(2026, 11, 2, 23, 30, 0, 0).getTime();
    const quietSettings = {
      ...seed.notificationSettings,
      quietHoursEnabled: true,
      quietHoursStart: '22:30',
      quietHoursEnd: '07:00',
      allowVipBreakthrough: false,
      allowUrgentBreakthrough: true,
    };

    expect(isWithinQuietHours(quietSettings, lateNight)).toBe(true);
    expect(isWithinQuietHours(quietSettings, daytimeDate)).toBe(false);

    // Non-VIP regular question held during quiet hours
    const regularMsg = {
      ...seed.messages['msg_recruit_1'],
      id: 'msg_late_reg',
      isUnread: true,
    };
    const heldRes = evaluateEmailNotification(regularMsg, undefined, {
      accountEmail: 'alex@northstar.dev',
      settings: quietSettings,
      vipSenders: [],
      blockedSenders: [],
      affinities: {},
      labels: [],
      now: lateNight,
    });
    expect(heldRes.shouldNotify).toBe(false);
    expect(heldRes.heldByQuietHours).toBe(true);
    expect(heldRes.channel).toBe('smart-digest');

    // Urgent 2FA code breaks through Quiet Hours
    const otpMsg = { ...seed.messages['msg_otp_1'], isUnread: true };
    const urgentBreak = evaluateEmailNotification(otpMsg, undefined, {
      accountEmail: 'alex@northstar.dev',
      settings: quietSettings,
      vipSenders: [],
      blockedSenders: [],
      affinities: {},
      labels: [],
      magicCues: extractMagicCuesLocally(otpMsg),
      now: lateNight,
    });
    expect(urgentBreak.shouldNotify).toBe(true);
    expect(urgentBreak.priority).toBe('urgent');
  });

  it('updates SenderAffinity from explicit Wanted / Unwanted user feedback', () => {
    const wanted = updateSenderAffinityFromFeedback(
      undefined,
      'mentor@example.com',
      'Mentor',
      'wanted',
      daytimeDate
    );
    expect(computeAffinityDelta(wanted)).toBeGreaterThan(0);

    const unwanted = updateSenderAffinityFromFeedback(
      undefined,
      'noisy@example.com',
      'Noisy',
      'unwanted',
      daytimeDate
    );
    expect(computeAffinityDelta(unwanted)).toBeLessThan(0);
  });
});
