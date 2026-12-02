import { beforeEach, describe, expect, it } from 'vitest';
import { useMailStore } from '@/store/mailStore';

describe('mailStore end-to-end flows', () => {
  beforeEach(async () => {
    await useMailStore.getState().resetDemoData();
    useMailStore.getState().updateNotificationSettings({
      quietHoursEnabled: false,
    });
  });

  it('hydrates seed data, archives a thread, and restores it via performUndo', () => {
    const store = useMailStore.getState();
    const targetId = 'thr_sam_pickup';
    expect(store.threads[targetId].labelIds).toContain('INBOX');

    store.archiveThreads([targetId]);
    expect(useMailStore.getState().threads[targetId].labelIds).not.toContain(
      'INBOX'
    );
    expect(useMailStore.getState().undoAction).not.toBeNull();

    useMailStore.getState().performUndo();
    expect(useMailStore.getState().threads[targetId].labelIds).toContain(
      'INBOX'
    );
  });

  it('snoozes and unsnoozes threads', () => {
    const store = useMailStore.getState();
    const targetId = 'thr_dentist';
    const futureTs = Date.now() + 3600_000;

    store.snoozeThreads([targetId], futureTs);
    let thr = useMailStore.getState().threads[targetId];
    expect(thr.snoozedUntil).toBe(futureTs);
    expect(thr.labelIds).toContain('SNOOZED');
    expect(thr.labelIds).not.toContain('INBOX');

    useMailStore.getState().unsnoozeThread(targetId);
    thr = useMailStore.getState().threads[targetId];
    expect(thr.snoozedUntil).toBeUndefined();
    expect(thr.labelIds).toContain('INBOX');
  });

  it('creates nested custom labels and retroactively applies new Gmail filters', () => {
    const store = useMailStore.getState();
    const newLbl = store.createLabel({
      name: 'Shopping/Clothing',
      accountId: 'acc_personal',
    });

    const { affectedThreadsCount } = useMailStore.getState().createFilter({
      accountId: 'ALL',
      name: 'Auto-archive Everlane',
      criteria: { from: 'everlane.example.com' },
      action: {
        skipInbox: true,
        markAsRead: true,
        addLabelIds: [newLbl.id],
      },
      applyRetroactively: true,
    });

    expect(affectedThreadsCount).toBe(1);
    const updatedPromo = useMailStore.getState().threads['thr_promo_1'];
    expect(updatedPromo.labelIds).toContain(newLbl.id);
    expect(updatedPromo.labelIds).not.toContain('INBOX');
    expect(updatedPromo.isUnread).toBe(false);
  });

  it('simulates incoming urgent vs promo emails and learns from user feedback', async () => {
    const store = useMailStore.getState();

    // 1. Flash promo is silenced and does NOT trigger activeBanner
    const promoDecision = await store.simulateIncomingEmail('sim_flash_promo');
    expect(promoDecision).not.toBeNull();
    expect(promoDecision!.shouldNotify).toBe(false);
    expect(useMailStore.getState().activeBanner).toBeNull();

    // 2. Urgent 2FA code IS notified and triggers activeBanner
    const otpDecision = await store.simulateIncomingEmail('sim_2fa_code');
    expect(otpDecision).not.toBeNull();
    expect(otpDecision!.shouldNotify).toBe(true);
    expect(otpDecision!.priority).toBe('urgent');
    expect(useMailStore.getState().activeBanner?.id).toBe(otpDecision!.id);

    // 3. Feedback updates SenderAffinity
    useMailStore
      .getState()
      .submitNotificationFeedback(promoDecision!.id, 'unwanted');
    const updatedAff =
      useMailStore.getState().affinities[
        promoDecision!.senderEmail.toLowerCase()
      ];
    expect(updatedAff.explicitUnwanted).toBe(1);
  });

  it('saves drafts and sends replies + scheduled messages cleanly', async () => {
    const store = useMailStore.getState();
    const draftThreadId = store.saveDraft({
      mode: 'new',
      accountId: 'acc_personal',
      to: ['sam.rivera@gmail.com'],
      cc: [],
      bcc: [],
      subject: 'Dinner tonight?',
      bodyText: 'Want to grab ramen at 7?',
      attachments: [],
    });

    expect(useMailStore.getState().threads[draftThreadId].labelIds).toContain(
      'DRAFT'
    );

    const { threadId } = await useMailStore.getState().sendEmail({
      threadId: draftThreadId,
      draftMessageId:
        useMailStore.getState().threads[draftThreadId].messageIds[0],
      mode: 'draft',
      accountId: 'acc_personal',
      to: ['sam.rivera@gmail.com'],
      cc: [],
      bcc: [],
      subject: 'Dinner tonight?',
      bodyText: 'Want to grab ramen at 7?',
      attachments: [],
    });

    expect(useMailStore.getState().threads[threadId].labelIds).toContain('SENT');
    expect(useMailStore.getState().threads[threadId].labelIds).not.toContain(
      'DRAFT'
    );
  });
});
