import {
  AIProviderKind,
  EmailMessage,
  EmailThread,
  GmailLabel,
  LabelNotifyOverride,
  MagicCueEntity,
  NotificationDecision,
  NotificationPriority,
  NotificationSettings,
  NotificationSignal,
  SenderAffinity,
} from '@/types/mail';
import { aiEngine } from '@/services/ai/aiEngine';
import { stripQuotedTextAndSignatures } from '@/services/ai/localHeuristicEngine';

export interface NotificationEvalContext {
  accountEmail: string;
  settings: NotificationSettings;
  vipSenders: string[];
  blockedSenders: string[];
  affinities: Record<string, SenderAffinity>;
  labels: GmailLabel[];
  magicCues?: MagicCueEntity[];
  filterNotifyOverride?: LabelNotifyOverride;
  userParticipatedInThread?: boolean;
  now?: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function parseMinutesOfDay(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function isWithinQuietHours(
  settings: NotificationSettings,
  timestampMs: number
): boolean {
  if (!settings.quietHoursEnabled) return false;
  const start = parseMinutesOfDay(settings.quietHoursStart);
  const end = parseMinutesOfDay(settings.quietHoursEnd);
  if (start === null || end === null || start === end) return false;

  const d = new Date(timestampMs);
  const current = d.getHours() * 60 + d.getMinutes();

  if (start < end) {
    return current >= start && current < end;
  }
  // Overnight wrap (e.g. 22:00 -> 07:00)
  return current >= start || current < end;
}

export function computeAffinityDelta(affinity?: SenderAffinity): number {
  if (!affinity) return 0;
  let delta = 0;

  delta += affinity.explicitWanted * 16;
  delta -= affinity.explicitUnwanted * 22;

  if (affinity.totalReceived >= 2) {
    const replyRate = affinity.totalReplied / affinity.totalReceived;
    const openRate = affinity.totalOpened / affinity.totalReceived;
    const archiveRate = affinity.totalQuickArchived / affinity.totalReceived;

    if (replyRate >= 0.4) delta += 12;
    else if (replyRate > 0) delta += 6;

    if (openRate >= 0.6) delta += 6;
    if (affinity.totalStarred > 0) delta += Math.min(8, affinity.totalStarred * 3);

    if (archiveRate >= 0.6 && replyRate === 0) {
      delta -= 14;
    }
  }

  return clamp(Math.round(delta), -25, 25);
}

export function updateSenderAffinityFromFeedback(
  existing: SenderAffinity | undefined,
  senderEmail: string,
  senderName: string | undefined,
  feedback: 'wanted' | 'unwanted',
  now = Date.now()
): SenderAffinity {
  const key = senderEmail.trim().toLowerCase();
  const base: SenderAffinity = existing ?? {
    email: key,
    displayName: senderName,
    totalReceived: 1,
    totalOpened: 0,
    totalReplied: 0,
    totalStarred: 0,
    totalQuickArchived: 0,
    explicitWanted: 0,
    explicitUnwanted: 0,
    lastInteractionAt: now,
  };

  return {
    ...base,
    displayName: senderName || base.displayName,
    explicitWanted:
      feedback === 'wanted' ? base.explicitWanted + 1 : base.explicitWanted,
    explicitUnwanted:
      feedback === 'unwanted'
        ? base.explicitUnwanted + 1
        : base.explicitUnwanted,
    lastInteractionAt: now,
  };
}

export function recordSenderEngagement(
  existing: SenderAffinity | undefined,
  senderEmail: string,
  senderName: string | undefined,
  event: 'received' | 'opened' | 'replied' | 'starred' | 'quick_archived',
  now = Date.now()
): SenderAffinity {
  const key = senderEmail.trim().toLowerCase();
  const base: SenderAffinity = existing ?? {
    email: key,
    displayName: senderName,
    totalReceived: 0,
    totalOpened: 0,
    totalReplied: 0,
    totalStarred: 0,
    totalQuickArchived: 0,
    explicitWanted: 0,
    explicitUnwanted: 0,
    lastInteractionAt: now,
  };

  return {
    ...base,
    displayName: senderName || base.displayName,
    totalReceived: base.totalReceived + (event === 'received' ? 1 : 0),
    totalOpened: base.totalOpened + (event === 'opened' ? 1 : 0),
    totalReplied: base.totalReplied + (event === 'replied' ? 1 : 0),
    totalStarred: base.totalStarred + (event === 'starred' ? 1 : 0),
    totalQuickArchived:
      base.totalQuickArchived + (event === 'quick_archived' ? 1 : 0),
    lastInteractionAt: now,
  };
}

function buildDecision(
  message: EmailMessage,
  now: number,
  partial: Omit<
    NotificationDecision,
    | 'id'
    | 'messageId'
    | 'threadId'
    | 'accountId'
    | 'senderEmail'
    | 'senderName'
    | 'subject'
    | 'snippet'
    | 'receivedAt'
  >
): NotificationDecision {
  return {
    id: `notif_${message.id}_${now}`,
    messageId: message.id,
    threadId: message.threadId,
    accountId: message.accountId,
    senderEmail: message.from.email,
    senderName: message.from.name || message.from.email,
    subject: message.subject,
    snippet: message.snippet,
    receivedAt: message.date || now,
    ...partial,
  };
}

export function evaluateEmailNotification(
  message: EmailMessage,
  thread: EmailThread | undefined,
  context: NotificationEvalContext
): NotificationDecision {
  const now = context.now ?? Date.now();
  const { settings } = context;
  const senderLower = message.from.email.trim().toLowerCase();
  const accountLower = context.accountEmail.trim().toLowerCase();
  const signals: NotificationSignal[] = [];

  // Immediate silencers
  if (settings.mode === 'off') {
    return buildDecision(message, now, {
      shouldNotify: false,
      priority: 'silent',
      score: 0,
      channel: 'silent',
      reason: 'Notifications are turned off',
      signals: [{ label: 'Notifications Off', delta: 0, kind: 'neutral' }],
    });
  }

  if (!message.isUnread) {
    return buildDecision(message, now, {
      shouldNotify: false,
      priority: 'silent',
      score: 0,
      channel: 'silent',
      reason: 'Message is already marked as read',
      signals: [{ label: 'Already read', delta: 0, kind: 'neutral' }],
    });
  }

  if (
    message.labelIds.some((l) =>
      ['SPAM', 'TRASH', 'DRAFT', 'SENT', 'OUTBOX'].includes(l)
    ) ||
    message.isSent ||
    message.isDraft ||
    senderLower === accountLower
  ) {
    return buildDecision(message, now, {
      shouldNotify: false,
      priority: 'silent',
      score: 0,
      channel: 'silent',
      reason: 'Excluded folder or self-sent message',
      signals: [{ label: 'Non-inbox / Self', delta: 0, kind: 'neutral' }],
    });
  }

  if (thread?.isMuted) {
    return buildDecision(message, now, {
      shouldNotify: false,
      priority: 'silent',
      score: 0,
      channel: 'silent',
      reason: 'Conversation is muted',
      signals: [{ label: 'Muted thread', delta: -100, kind: 'negative' }],
    });
  }

  if (
    context.blockedSenders.some((b) => b.trim().toLowerCase() === senderLower)
  ) {
    return buildDecision(message, now, {
      shouldNotify: false,
      priority: 'silent',
      score: 0,
      channel: 'silent',
      reason: 'Sender is blocked',
      signals: [{ label: 'Blocked sender', delta: -100, kind: 'negative' }],
    });
  }

  // Check label-level notification overrides
  let labelOverride: LabelNotifyOverride | undefined;
  for (const lid of message.labelIds) {
    const lbl = context.labels.find((l) => l.id === lid);
    if (lbl?.notifyOverride === 'never') {
      labelOverride = 'never';
      break;
    }
    if (lbl?.notifyOverride === 'always') {
      labelOverride = 'always';
    }
  }

  const effectiveOverride =
    context.filterNotifyOverride && context.filterNotifyOverride !== 'default'
      ? context.filterNotifyOverride
      : labelOverride;

  if (effectiveOverride === 'never') {
    return buildDecision(message, now, {
      shouldNotify: false,
      priority: 'silent',
      score: 0,
      channel: 'silent',
      reason: 'Silenced by filter or label rule',
      signals: [{ label: 'Rule: Never notify', delta: -100, kind: 'negative' }],
    });
  }

  if (effectiveOverride === 'always') {
    return buildDecision(message, now, {
      shouldNotify: true,
      priority: 'urgent',
      score: 95,
      channel: 'urgent-mail',
      reason: 'Always-notify filter or label rule matched',
      signals: [{ label: 'Rule: Always notify', delta: 95, kind: 'positive' }],
    });
  }

  if (settings.mode === 'all') {
    const quiet = isWithinQuietHours(settings, now);
    return buildDecision(message, now, {
      shouldNotify: !quiet,
      priority: quiet ? 'digest' : 'important',
      score: 75,
      channel: quiet ? 'smart-digest' : 'important-mail',
      reason: quiet
        ? 'Held for Smart Digest during Quiet Hours'
        : 'All Mail notifications enabled',
      heldByQuietHours: quiet,
      signals: [{ label: 'Mode: All Mail', delta: 75, kind: 'positive' }],
    });
  }

  // Compute smart signal score
  let score = 20;
  const cleanBody = stripQuotedTextAndSignatures(message.bodyText);
  const fullText = `${message.subject}\n${cleanBody}`;
  const cues = context.magicCues ?? thread?.magicCues ?? [];

  const isVip = context.vipSenders.some(
    (v) => v.trim().toLowerCase() === senderLower
  );
  if (isVip) {
    score += 50;
    signals.push({ label: 'VIP Sender', delta: 50, kind: 'positive' });
  }

  const hasOtpCue =
    cues.some((c) => c.type === 'otp') ||
    /\b(verification code|security code|2fa|one-time passcode|suspicious sign-in|unauthorized login)\b/i.test(
      fullText
    );
  if (hasOtpCue) {
    score += 62;
    signals.push({ label: 'Security / 2FA Code', delta: 62, kind: 'positive' });
  }

  const hasUrgentFlightCue =
    cues.some((c) => c.type === 'flight' && c.isUrgent) ||
    /\b(gate change|flight.*delayed|delayed by|boarding now|cancelled flight)\b/i.test(
      fullText
    );
  if (hasUrgentFlightCue) {
    score += 44;
    signals.push({
      label: 'Flight Delay / Gate Alert',
      delta: 44,
      kind: 'positive',
    });
  }

  const hasPackageDeliveryToday =
    cues.some((c) => c.type === 'package' && c.isUrgent) ||
    /\b(out for delivery|arriving today|delivered to your)\b/i.test(fullText);
  if (hasPackageDeliveryToday) {
    score += 28;
    signals.push({
      label: 'Package Delivery Today',
      delta: 28,
      kind: 'positive',
    });
  }

  const hasBulkHeader =
    Boolean(message.headers.listUnsubscribe) ||
    /\b(bulk|list)\b/i.test(message.headers.precedence ?? '') ||
    /auto-generated|auto-replied/i.test(message.headers.autoSubmitted ?? '');

  const isNoReplySender = /\b(no-?reply|newsletter|marketing|promo|deals|digest)\b/i.test(
    senderLower
  );

  const isPromoCopy =
    /\b(\d{1,2}%\s*off|flash sale|limited time|promo code|coupon|shop now|exclusive offer|black friday|cyber monday|unsubscribe here|view in browser)\b/i.test(
      fullText
    );

  const isPromoCategory = message.labelIds.includes('CATEGORY_PROMOTIONS');
  const isSocialCategory = message.labelIds.includes('CATEGORY_SOCIAL');
  const isForumsCategory = message.labelIds.includes('CATEGORY_FORUMS');
  const isUpdatesCategory = message.labelIds.includes('CATEGORY_UPDATES');

  if (isPromoCategory) {
    score -= 55;
    signals.push({ label: 'Promotions Category', delta: -55, kind: 'negative' });
  }
  if (isSocialCategory && !settings.notifyCategories.social) {
    score -= 35;
    signals.push({ label: 'Social Category', delta: -35, kind: 'negative' });
  }
  if (isForumsCategory && !settings.notifyCategories.forums) {
    score -= 35;
    signals.push({ label: 'Forums Category', delta: -35, kind: 'negative' });
  }
  if (isUpdatesCategory && !settings.notifyCategories.updates && !hasOtpCue && !hasUrgentFlightCue && !hasPackageDeliveryToday) {
    score -= 10;
    signals.push({ label: 'Updates Category', delta: -10, kind: 'negative' });
  }

  if (hasBulkHeader) {
    score -= 30;
    signals.push({
      label: 'Bulk / List-Unsubscribe Header',
      delta: -30,
      kind: 'negative',
    });
  } else if (isNoReplySender && !hasOtpCue && !hasUrgentFlightCue && !hasPackageDeliveryToday) {
    score -= 14;
    signals.push({ label: 'Automated Sender', delta: -14, kind: 'negative' });
  }

  if (isPromoCopy && !hasOtpCue && !hasUrgentFlightCue) {
    score -= 25;
    signals.push({ label: 'Promotional Copy', delta: -25, kind: 'negative' });
  }

  if (context.userParticipatedInThread) {
    score += 35;
    signals.push({
      label: 'Reply to Active Conversation',
      delta: 35,
      kind: 'positive',
    });
  }

  const isDirectPerson =
    !hasBulkHeader &&
    !isNoReplySender &&
    !isPromoCategory &&
    message.to.some((t) => t.email.trim().toLowerCase() === accountLower);

  if (isDirectPerson) {
    score += 28;
    signals.push({ label: 'Direct Person-to-Person', delta: 28, kind: 'positive' });
  }

  const hasUrgentKeywords =
    /\b(urgent|asap|immediately|eod|action required|payment failed|overdue|past due|incident|outage|pagerduty|critical)\b/i.test(
      fullText
    );
  if (hasUrgentKeywords && !isPromoCategory && !isPromoCopy) {
    score += 24;
    signals.push({ label: 'Urgent / Action Intent', delta: 24, kind: 'positive' });
  } else if (isDirectPerson && /\?/.test(cleanBody)) {
    score += 15;
    signals.push({ label: 'Direct Question', delta: 15, kind: 'positive' });
  }

  if (message.isImportant || message.labelIds.includes('IMPORTANT')) {
    score += 15;
    signals.push({ label: 'Marked Important', delta: 15, kind: 'positive' });
  }

  const affinity = context.affinities[senderLower];
  const affinityDelta = computeAffinityDelta(affinity);
  if (affinityDelta !== 0) {
    score += affinityDelta;
    signals.push({
      label:
        affinityDelta > 0
          ? 'High Sender Engagement / Wanted'
          : 'Low Engagement / Unwanted',
      delta: affinityDelta,
      kind: affinityDelta > 0 ? 'positive' : 'negative',
    });
  }

  const finalScore = clamp(Math.round(score), 0, 100);

  // Check mode-specific gating
  let shouldNotify = false;
  let priority: NotificationPriority = 'silent';

  if (settings.mode === 'vip_urgent') {
    shouldNotify = isVip || finalScore >= 80;
    priority = shouldNotify ? 'urgent' : finalScore >= 40 ? 'digest' : 'silent';
  } else if (settings.mode === 'primary_only') {
    const isPrimary =
      !isPromoCategory &&
      !isSocialCategory &&
      !isForumsCategory &&
      !isUpdatesCategory;
    shouldNotify = (isPrimary && !hasBulkHeader && settings.notifyCategories.primary) || isVip;
    priority = finalScore >= 80 ? 'urgent' : shouldNotify ? 'important' : 'silent';
  } else {
    // 'smart' mode
    if (isPromoCategory && !isVip && !settings.notifyCategories.promotions) {
      shouldNotify = false;
      priority = 'silent';
    } else if (finalScore >= 80) {
      shouldNotify = true;
      priority = 'urgent';
    } else if (finalScore >= 58) {
      shouldNotify = true;
      priority = 'important';
    } else if (finalScore >= 35) {
      shouldNotify = false;
      priority = 'digest';
    } else {
      shouldNotify = false;
      priority = 'silent';
    }
  }

  // Quiet Hours enforcement
  const inQuietHours = isWithinQuietHours(settings, now);
  let heldByQuietHours = false;
  if (shouldNotify && inQuietHours) {
    const canBreak =
      (isVip && settings.allowVipBreakthrough) ||
      (priority === 'urgent' && settings.allowUrgentBreakthrough);
    if (!canBreak) {
      shouldNotify = false;
      heldByQuietHours = true;
      priority = 'digest';
      signals.push({
        label: 'Held by Quiet Hours',
        delta: 0,
        kind: 'neutral',
      });
    } else {
      signals.push({
        label: 'Quiet Hours Breakthrough',
        delta: 0,
        kind: 'positive',
      });
    }
  }

  const channel: NotificationDecision['channel'] = !shouldNotify
    ? priority === 'digest'
      ? 'smart-digest'
      : 'silent'
    : priority === 'urgent'
      ? 'urgent-mail'
      : 'important-mail';

  const topReasons = signals
    .filter((s) => (shouldNotify ? s.delta > 0 : s.delta < 0))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 2)
    .map((s) => s.label);

  const reason = heldByQuietHours
    ? 'Held for Smart Digest during Quiet Hours'
    : shouldNotify
      ? topReasons.length > 0
        ? `Notified: ${topReasons.join(' + ')}`
        : 'Notified as important mail'
      : topReasons.length > 0
        ? `Silenced: ${topReasons.join(' + ')}`
        : 'Below smart notification threshold';

  return buildDecision(message, now, {
    shouldNotify,
    priority,
    score: finalScore,
    channel,
    reason,
    heldByQuietHours,
    signals,
  });
}

export async function evaluateEmailNotificationAsync(
  message: EmailMessage,
  thread: EmailThread | undefined,
  context: NotificationEvalContext,
  aiConfig: {
    preferredProvider: AIProviderKind | 'auto';
    activeLlamaModelPath?: string;
  }
): Promise<NotificationDecision> {
  const base = evaluateEmailNotification(message, thread, context);
  if (
    !context.settings.useOnDeviceAITieBreaker ||
    context.settings.mode !== 'smart' ||
    base.heldByQuietHours ||
    base.score < 38 ||
    base.score > 68 ||
    message.labelIds.includes('CATEGORY_PROMOTIONS')
  ) {
    return base;
  }

  const aiResult = await aiEngine.classifyNotificationWithAI(message, aiConfig);
  if (!aiResult) return base;

  const adjusted = clamp(Math.round(base.score + aiResult.importanceBoost), 0, 100);
  const shouldNotify = adjusted >= 58;
  const priority: NotificationPriority =
    adjusted >= 80
      ? 'urgent'
      : adjusted >= 58
        ? 'important'
        : adjusted >= 35
          ? 'digest'
          : 'silent';

  return {
    ...base,
    score: adjusted,
    shouldNotify,
    priority,
    channel: !shouldNotify
      ? priority === 'digest'
        ? 'smart-digest'
        : 'silent'
      : priority === 'urgent'
        ? 'urgent-mail'
        : 'important-mail',
    aiPreview: aiResult.preview,
    signals: [
      ...base.signals,
      {
        label: 'On-Device AI Triage',
        delta: Math.round(aiResult.importanceBoost),
        kind: aiResult.importanceBoost >= 0 ? 'positive' : 'negative',
      },
    ],
  };
}
