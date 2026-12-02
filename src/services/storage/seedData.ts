import {
  Account,
  AppSettings,
  EmailMessage,
  EmailThread,
  GmailFilter,
  GmailLabel,
  NotificationDecision,
  NotificationSettings,
  SenderAffinity,
} from '@/types/mail';
import { extractMagicCuesLocally } from '@/services/ai/localHeuristicEngine';
import { evaluateEmailNotification } from '@/services/notifications/smartNotificationEngine';

export interface SeedDataset {
  accounts: Account[];
  labels: GmailLabel[];
  threads: Record<string, EmailThread>;
  messages: Record<string, EmailMessage>;
  filters: GmailFilter[];
  vipSenders: string[];
  blockedSenders: string[];
  affinities: Record<string, SenderAffinity>;
  notificationLog: NotificationDecision[];
  settings: AppSettings;
  notificationSettings: NotificationSettings;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  inboxCategoriesEnabled: true,
  enabledCategories: {
    social: true,
    updates: true,
    forums: true,
    promotions: true,
  },
  swipeLeft: 'archive',
  swipeRight: 'toggle_read',
  undoSendDelaySeconds: 5,
  blockRemoteImages: true,
  aiPreferredProvider: 'auto',
  autoSummarizeThreads: true,
  magicCueEnabled: true,
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  mode: 'smart',
  quietHoursEnabled: true,
  quietHoursStart: '22:30',
  quietHoursEnd: '07:00',
  allowVipBreakthrough: true,
  allowUrgentBreakthrough: true,
  notifyCategories: {
    primary: true,
    updates: false,
    social: false,
    forums: false,
    promotions: false,
  },
  useOnDeviceAITieBreaker: true,
};

const MIN = 60_000;
const HR = 60 * MIN;
const DAY = 24 * HR;

export function createSeedDataset(now = Date.now()): SeedDataset {
  const accounts: Account[] = [
    {
      id: 'acc_personal',
      email: 'alex.morgan@gmail.com',
      displayName: 'Alex Morgan',
      avatarColor: '#1A73E8',
      mode: 'demo',
      lastSyncedAt: now - 3 * MIN,
    },
    {
      id: 'acc_work',
      email: 'alex@northstar.dev',
      displayName: 'Alex Morgan (Work)',
      avatarColor: '#188038',
      mode: 'demo',
      lastSyncedAt: now - 5 * MIN,
    },
  ];

  const labels: GmailLabel[] = [
    {
      id: 'lbl_work_eng',
      accountId: 'acc_work',
      name: 'Work/Engineering',
      type: 'user',
      color: { backgroundColor: '#E8F0FE', textColor: '#1967D2' },
      labelListVisibility: 'labelShow',
      notifyOverride: 'default',
    },
    {
      id: 'lbl_work_recruiting',
      accountId: 'acc_work',
      name: 'Work/Recruiting',
      type: 'user',
      color: { backgroundColor: '#F3E8FD', textColor: '#8430CE' },
      labelListVisibility: 'labelShow',
      notifyOverride: 'default',
    },
    {
      id: 'lbl_travel_sfo',
      accountId: 'acc_personal',
      name: 'Travel/SFO-Trip',
      type: 'user',
      color: { backgroundColor: '#E4F7FB', textColor: '#007B83' },
      labelListVisibility: 'labelShow',
      notifyOverride: 'always',
    },
    {
      id: 'lbl_finance_receipts',
      accountId: 'acc_personal',
      name: 'Finance/Receipts',
      type: 'user',
      color: { backgroundColor: '#E6F4EA', textColor: '#137333' },
      labelListVisibility: 'labelShow',
      notifyOverride: 'default',
    },
    {
      id: 'lbl_personal_health',
      accountId: 'acc_personal',
      name: 'Personal/Health',
      type: 'user',
      color: { backgroundColor: '#FCE8F3', textColor: '#B80672' },
      labelListVisibility: 'labelShow',
      notifyOverride: 'always',
    },
  ];

  const messagesList: EmailMessage[] = [
    // 1. Cross-email Magic Cue thread (Primary, Personal) - newest!
    {
      id: 'msg_sam_1',
      threadId: 'thr_sam_pickup',
      accountId: 'acc_personal',
      from: { name: 'Sam Rivera', email: 'sam.rivera@gmail.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'SFO airport pickup on Dec 5',
      snippet:
        "Hey! When does your flight land at SFO on Dec 5, and what hotel are you staying at? I'll come pick you up.",
      bodyText:
        "Hey Alex!\n\nExcited you're flying out next week. When does your flight land at SFO on Dec 5, and what hotel are you staying at? I'll come pick you up at arrivals and drop you off.\n\nAlso let me know if you want to grab dinner around 7 PM.\n\nCheers,\nSam",
      date: now - 14 * MIN,
      labelIds: ['INBOX', 'UNREAD', 'IMPORTANT', 'lbl_travel_sfo'],
      isUnread: true,
      isStarred: true,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 1650,
    },

    // 2. GitHub 2FA Code (Updates / Primary-relevant security cue)
    {
      id: 'msg_otp_1',
      threadId: 'thr_github_otp',
      accountId: 'acc_work',
      from: { name: 'GitHub Security', email: 'noreply@github.com' },
      to: [{ name: 'Alex Morgan', email: 'alex@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: '[GitHub] Please verify your device',
      snippet: 'Verification code: 482910. Expires in 10 minutes.',
      bodyText:
        'Hey alex-morgan,\n\nA sign-in attempt from San Francisco / London requires a verification code.\n\nVerification code: 482910\n\nThis code expires in 10 minutes.\n\nThanks,\nThe GitHub Team',
      date: now - 32 * MIN,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 1420,
    },

    // 3. Multi-message Engineering Architecture Thread (Work)
    {
      id: 'msg_arch_1',
      threadId: 'thr_arch_review',
      accountId: 'acc_work',
      from: { name: 'Marcus Vance', email: 'marcus@northstar.dev' },
      to: [
        { name: 'Alex Morgan', email: 'alex@northstar.dev' },
        { name: 'Elena Rostova', email: 'elena@northstar.dev' },
      ],
      cc: [],
      bcc: [],
      subject: 'SQLite Sync Engine Architecture Review',
      snippet:
        'Sharing the draft RFC for offline-first incremental sync with historyId checkpointing.',
      bodyText:
        'Hi team,\n\nSharing the draft RFC for our offline-first incremental sync engine with Gmail historyId checkpointing.\n\nKey decision needed: should we store raw MIME bodies in SQLite FTS5 or strip HTML tags before indexing? Stripping HTML saves 62% disk space.\n\nPlease review before Thursday at 3 PM.\n\nBest,\nMarcus',
      date: now - 6 * HR,
      labelIds: ['INBOX', 'IMPORTANT', 'lbl_work_eng'],
      isUnread: false,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [
        {
          id: 'att_rfc_pdf',
          filename: 'sync-engine-rfc-v2.pdf',
          mimeType: 'application/pdf',
          size: 428_400,
        },
      ],
      headers: { messageId: '<arch-1@northstar.dev>' },
      sizeBytes: 432_000,
    },
    {
      id: 'msg_arch_2',
      threadId: 'thr_arch_review',
      accountId: 'acc_work',
      from: { name: 'Alex Morgan', email: 'alex@northstar.dev' },
      to: [
        { name: 'Marcus Vance', email: 'marcus@northstar.dev' },
        { name: 'Elena Rostova', email: 'elena@northstar.dev' },
      ],
      cc: [],
      bcc: [],
      subject: 'Re: SQLite Sync Engine Architecture Review',
      snippet:
        'Agreed on stripping HTML before FTS5 indexing. Let us also run Magic Cue extraction in the background queue.',
      bodyText:
        'Agreed on stripping HTML before FTS5 indexing — 62% savings is huge on mobile.\n\nLet us also run on-device Magic Cue extraction in the background sync worker so travel/package/OTP cards are ready instantly when opening a thread.\n\n— Alex',
      date: now - 3 * HR,
      labelIds: ['SENT', 'lbl_work_eng'],
      isUnread: false,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: true,
      attachments: [],
      headers: {
        messageId: '<arch-2@northstar.dev>',
        inReplyTo: '<arch-1@northstar.dev>',
      },
      sizeBytes: 2100,
    },
    {
      id: 'msg_arch_3',
      threadId: 'thr_arch_review',
      accountId: 'acc_work',
      from: { name: 'Elena Rostova', email: 'elena@northstar.dev' },
      to: [
        { name: 'Alex Morgan', email: 'alex@northstar.dev' },
        { name: 'Marcus Vance', email: 'marcus@northstar.dev' },
      ],
      cc: [],
      bcc: [],
      subject: 'Re: SQLite Sync Engine Architecture Review',
      snippet:
        'Confirmed! I benchmarked SQLite WAL mode on iOS and Android: 1,500 threads query in 4ms. Could you approve the PR by 4 PM?',
      bodyText:
        'Confirmed! I benchmarked SQLite WAL mode on iOS and Android: 1,500 threads query in 4ms.\n\nAction item: Alex, could you approve PR #418 before 4 PM today so Marcus can merge the checkpoint migration?\n\nThanks,\nElena',
      date: now - 52 * MIN,
      labelIds: ['INBOX', 'UNREAD', 'IMPORTANT', 'lbl_work_eng'],
      isUnread: true,
      isStarred: true,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {
        messageId: '<arch-3@northstar.dev>',
        inReplyTo: '<arch-2@northstar.dev>',
      },
      sizeBytes: 2450,
    },

    // 4. Urgent PagerDuty Incident Alert (Work)
    {
      id: 'msg_pd_1',
      threadId: 'thr_pagerduty',
      accountId: 'acc_work',
      from: { name: 'PagerDuty Alerts', email: 'alerts@pagerduty.com' },
      to: [{ name: 'Alex Morgan', email: 'alex@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: '[URGENT] Elevated p99 latency on api-eu-west (Incident #902)',
      snippet:
        'Action required: p99 API latency exceeded 1,200ms threshold for 5 minutes.',
      bodyText:
        'Incident #902 triggered at 13:10 UTC.\n\nService: api-eu-west\nSeverity: Critical / Urgent\nAction required: Please acknowledge and inspect connection pool saturation on db-replica-02.',
      date: now - 95 * MIN,
      labelIds: ['INBOX', 'UNREAD', 'IMPORTANT', 'lbl_work_eng'],
      isUnread: true,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 1780,
    },

    // 5. Promo #1 in Promotions tab (never injected in Primary, strictly chronological)
    {
      id: 'msg_promo_1',
      threadId: 'thr_promo_1',
      accountId: 'acc_personal',
      from: { name: 'Everlane', email: 'hello@everlane.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: '40% OFF Winter Cashmere — 48-Hour Flash Sale',
      snippet:
        'Shop our lowest prices of the season. Limited time offer ends Sunday night.',
      bodyText:
        'WINTER FLASH SALE: 40% off cashmere sweaters and outerwear.\n\nUse promo code WINTER40 at checkout. Shop now.\n\nUnsubscribe here to stop receiving promotional emails.',
      date: now - 2 * HR,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {
        listUnsubscribe: '<mailto:unsub@everlane.example.com>',
        precedence: 'bulk',
      },
      sizeBytes: 8400,
    },

    // 6. FedEx Package Out for Delivery (Updates)
    {
      id: 'msg_fedex_1',
      threadId: 'thr_fedex_pkg',
      accountId: 'acc_personal',
      from: { name: 'FedEx Delivery Alerts', email: 'tracking@fedex.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Out for delivery today: Keychron Q1 Pro Keyboard',
      snippet:
        'FedEx tracking number FX-794812093412 is out for delivery. Delivery window: 2:00 PM - 5:00 PM.',
      bodyText:
        'Good news, Alex!\n\nYour FedEx package is Out for delivery today.\n\nTracking Number: FX-794812093412\nDelivery window: Today, 2:00 PM - 5:00 PM\nSignature required: No\n\nTrack anytime in your inbox.',
      date: now - 2.5 * HR,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 2200,
    },

    // 7. British Airways Flight Confirmation (Primary/Updates + Travel/SFO-Trip)
    {
      id: 'msg_ba_1',
      threadId: 'thr_ba_flight',
      accountId: 'acc_personal',
      from: { name: 'British Airways', email: 'bookings@ba.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Your Flight Confirmation: LHR to SFO (BA 285)',
      snippet:
        'Flight BA 285 LHR -> SFO on Dec 5, 2026. Arrives at 14:30. Booking ref: XK7P9M.',
      bodyText:
        'Thank you for booking with British Airways.\n\nPassenger: Alex Morgan\nFlight: BA 285 (LHR -> SFO)\nDeparture: Dec 5, 2026 at 11:15 AM, Terminal 5\nArrives at 14:30 local time (San Francisco International)\nBooking ref: XK7P9M\nSeat: 14A (Window)\n\nManage your booking online 24 hours before departure.',
      date: now - 4 * HR,
      labelIds: ['INBOX', 'IMPORTANT', 'STARRED', 'lbl_travel_sfo'],
      isUnread: false,
      isStarred: true,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [
        {
          id: 'att_ba_boarding',
          filename: 'BA285-itinerary-XK7P9M.pdf',
          mimeType: 'application/pdf',
          size: 195_200,
        },
      ],
      headers: {},
      sizeBytes: 198_400,
    },

    // 8. Hotel Kabuki Confirmation (Primary + Travel/SFO-Trip)
    {
      id: 'msg_hotel_1',
      threadId: 'thr_hotel_kabuki',
      accountId: 'acc_personal',
      from: { name: 'Hotel Kabuki Reservations', email: 'reservations@hotelkabuki.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Booking Confirmed: Hotel Kabuki (Dec 5 – Dec 9)',
      snippet:
        'Confirmation #HK-88412. Check-in: Dec 5, 2026. Address: 1625 Post St, San Francisco, CA.',
      bodyText:
        'We look forward to welcoming you to Hotel Kabuki!\n\nConfirmation Number: HK-88412\nGuest: Alex Morgan\nCheck-in: Dec 5, 2026 (3:00 PM)\nCheck-out: Dec 9, 2026 (11:00 AM)\nAddress: 1625 Post St, San Francisco, CA 94115\nRoom: Deluxe King (Quiet Courtyard)\n\nLet our concierge know if you need airport transit.',
      date: now - 5 * HR,
      labelIds: ['INBOX', 'IMPORTANT', 'lbl_travel_sfo'],
      isUnread: false,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 3100,
    },

    // 9. AWS Bill Due (Updates + Finance/Receipts)
    {
      id: 'msg_aws_1',
      threadId: 'thr_aws_bill',
      accountId: 'acc_personal',
      from: { name: 'Amazon Web Services', email: 'no-reply-aws@amazon.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'AWS Billing Statement Available — $184.50',
      snippet:
        'Your November invoice #INV-2026-883 is ready. Amount due: $184.50 due Dec 15, 2026.',
      bodyText:
        'Hello Alex Morgan,\n\nYour AWS Billing Statement is now available.\n\nInvoice: INV-2026-883\nAmount due: $184.50\nDue Date: Dec 15, 2026\n\nAutopay is scheduled for the due date.',
      date: now - 8 * HR,
      labelIds: ['INBOX', 'CATEGORY_UPDATES', 'lbl_finance_receipts'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [
        {
          id: 'att_aws_inv',
          filename: 'AWS-Invoice-Nov-2026.pdf',
          mimeType: 'application/pdf',
          size: 84_500,
        },
      ],
      headers: {},
      sizeBytes: 88_000,
    },

    // 10. Dentist Appointment (Primary + Personal/Health)
    {
      id: 'msg_dentist_1',
      threadId: 'thr_dentist',
      accountId: 'acc_personal',
      from: { name: 'Bay Dental Care', email: 'appointments@baydental.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Appointment Reminder: Dental Checkup Thu, Dec 4 at 10:00 AM',
      snippet:
        'Confirming your appointment on Thu, Dec 4 at 10:00 AM. Location: 450 Sutter St, Suite 900.',
      bodyText:
        'Hi Alex,\n\nThis is a reminder for your upcoming dentist appointment.\n\nWhen: Thu, Dec 4 at 10:00 AM\nLocation: 450 Sutter St, Suite 900, San Francisco\n\nPlease reply if you need to reschedule.',
      date: now - 11 * HR,
      labelIds: ['INBOX', 'IMPORTANT', 'lbl_personal_health'],
      isUnread: false,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 1550,
    },

    // 11. Work Recruiting thread
    {
      id: 'msg_recruit_1',
      threadId: 'thr_recruiting',
      accountId: 'acc_work',
      from: { name: 'Priya Nair', email: 'priya@northstar.dev' },
      to: [{ name: 'Alex Morgan', email: 'alex@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: 'Staff Mobile Engineer interview debrief — Jordan Kim',
      snippet:
        'Can you submit your interview scorecard before tomorrow morning’s hiring committee?',
      bodyText:
        'Hi Alex,\n\nThanks for leading the systems architecture round with Jordan Kim yesterday.\n\nCan you submit your interview scorecard before tomorrow at 9:30 AM so we can finalize the debrief?\n\nBest,\nPriya',
      date: now - 14 * HR,
      labelIds: ['INBOX', 'UNREAD', 'IMPORTANT', 'lbl_work_recruiting'],
      isUnread: true,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 1700,
    },

    // 12. Social #1: GitHub PR review notification
    {
      id: 'msg_social_1',
      threadId: 'thr_social_gh',
      accountId: 'acc_work',
      from: { name: 'GitHub', email: 'notifications@github.com' },
      to: [{ name: 'Alex Morgan', email: 'alex@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: '[northstar/mobile] feat: add on-device sqlite search index (#418)',
      snippet:
        '@elena-rostova requested your review on #418: +412 -88 across 7 files.',
      bodyText:
        '@elena-rostova requested your review on pull request #418.\n\nChanges:\n- Add incremental FTS5 tokenizer\n- Keep search strictly chronological\n\nView on GitHub.',
      date: now - 18 * HR,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_SOCIAL', 'lbl_work_eng'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: { listUnsubscribe: '<https://github.com/notifications/unsubscribe>' },
      sizeBytes: 2600,
    },

    // 13. Social #2: Strava Club Activity
    {
      id: 'msg_social_2',
      threadId: 'thr_social_strava',
      accountId: 'acc_personal',
      from: { name: 'Strava', email: 'no-reply@strava.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Sam Rivera gave kudos to your Marin Headlands Ride',
      snippet: 'Sam Rivera and 6 others gave kudos on your 42 km Sunday ride.',
      bodyText:
        'Sam Rivera and 6 others gave kudos on your Marin Headlands Ride (42.4 km).\n\nUnsubscribe from email notifications.',
      date: now - 1.2 * DAY,
      labelIds: ['INBOX', 'CATEGORY_SOCIAL'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: { listUnsubscribe: '<https://strava.com/unsub>' },
      sizeBytes: 3200,
    },

    // 14. Forums #1: React Native Architecture Working Group
    {
      id: 'msg_forum_1',
      threadId: 'thr_forum_rn',
      accountId: 'acc_work',
      from: { name: 'React Native WG', email: 'wg-digest@reactnative.dev' },
      to: [{ name: 'Alex Morgan', email: 'alex@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: '[RN-WG] RFC: Standardized On-Device AI JSI Modules',
      snippet:
        'Discussion summary on shared TurboModule memory buffers for Apple Foundation Models & llama.cpp.',
      bodyText:
        'Weekly React Native Working Group thread.\n\nTopic: Standardized JSI memory buffers for local inference across Metal and Vulkan.\n\nReply to this mailing list or unsubscribe.',
      date: now - 1.5 * DAY,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_FORUMS'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: { precedence: 'list', listUnsubscribe: '<mailto:unsub@reactnative.dev>' },
      sizeBytes: 4100,
    },

    // 15. Forums #2: NixOS Discourse
    {
      id: 'msg_forum_2',
      threadId: 'thr_forum_nix',
      accountId: 'acc_personal',
      from: { name: 'NixOS Discourse', email: 'forum@discourse.nixos.org' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: '[NixOS] Flakes + Expo Metro caching tips on Linux',
      snippet: '4 new replies in your tracked topic about Node 24 + Nix devShells.',
      bodyText:
        'New replies in [NixOS] Flakes + Expo Metro caching tips on Linux.\n\nTo unsubscribe from this topic, update your preferences.',
      date: now - 2.1 * DAY,
      labelIds: ['INBOX', 'CATEGORY_FORUMS'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: { precedence: 'list', listUnsubscribe: '<https://discourse.nixos.org/unsub>' },
      sizeBytes: 3400,
    },

    // 16. Promo #2
    {
      id: 'msg_promo_2',
      threadId: 'thr_promo_2',
      accountId: 'acc_personal',
      from: { name: 'Spotify Premium', email: 'offers@spotify.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Get 3 months of Audiobooks+ for 50% off',
      snippet: 'Exclusive offer for Premium members — claim before Friday.',
      bodyText:
        'Unlock 3 months for 50% off! Limited time exclusive offer.\n\nUnsubscribe anytime.',
      date: now - 1.8 * DAY,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {
        listUnsubscribe: '<mailto:unsub@spotify.example.com>',
        precedence: 'bulk',
      },
      sizeBytes: 7200,
    },

    // 17. Promo #3
    {
      id: 'msg_promo_3',
      threadId: 'thr_promo_3',
      accountId: 'acc_personal',
      from: { name: 'Blue Bottle Coffee', email: 'newsletter@bluebottle.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Winter Blend is back + Free Shipping with promo code COZY',
      snippet: 'Roasted fresh in Oakland. Use promo code COZY on orders $35+.',
      bodyText:
        'Our Winter Single Origin is back. Use promo code COZY for free shipping.\n\nShop now or unsubscribe.',
      date: now - 2.6 * DAY,
      labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {
        listUnsubscribe: '<mailto:unsub@bluebottle.example.com>',
        precedence: 'bulk',
      },
      sizeBytes: 6800,
    },

    // 18. Promo #4
    {
      id: 'msg_promo_4',
      threadId: 'thr_promo_4',
      accountId: 'acc_work',
      from: { name: 'Figma Events', email: 'marketing@figma.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: 'Save 30% on Config 2027 Early Bird Passes',
      snippet: 'Reserve your early bird pass before prices go up next week.',
      bodyText:
        'Save 30% on Config Early Bird tickets! Limited time pricing.\n\nUnsubscribe.',
      date: now - 3.2 * DAY,
      labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {
        listUnsubscribe: '<mailto:unsub@figma.example.com>',
        precedence: 'bulk',
      },
      sizeBytes: 5900,
    },

    // 19. Update: Stripe Payout / Receipt
    {
      id: 'msg_stripe_1',
      threadId: 'thr_stripe',
      accountId: 'acc_personal',
      from: { name: 'Stripe Receipts', email: 'receipts@stripe.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Your receipt from Linear Orbit ($16.00)',
      snippet: 'Receipt #2091-4412 paid on Nov 29, 2026 via Visa ending in 4242.',
      bodyText:
        'Receipt from Linear Orbit\nAmount paid: $16.00\nInvoice #2091-4412\nPayment method: Visa ending in 4242.',
      date: now - 3.5 * DAY,
      labelIds: ['INBOX', 'CATEGORY_UPDATES', 'lbl_finance_receipts'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 2400,
    },

    // 20. Snoozed Thread (wakes tomorrow at 9 AM)
    {
      id: 'msg_snoozed_1',
      threadId: 'thr_snoozed_tax',
      accountId: 'acc_personal',
      from: { name: 'Clara Hayes CPA', email: 'clara@hayestax.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Q4 estimated tax worksheet ready for review',
      snippet: 'Please review the attached Q4 worksheet before Jan 10.',
      bodyText:
        'Hi Alex,\n\nI prepared your Q4 estimated tax worksheet. Let me know if you want to adjust withholding before January.\n\nBest,\nClara',
      date: now - 4 * DAY,
      labelIds: ['SNOOZED', 'lbl_finance_receipts'],
      isUnread: false,
      isStarred: false,
      isImportant: true,
      isDraft: false,
      isSent: false,
      attachments: [
        {
          id: 'att_tax_xlsx',
          filename: 'Q4-tax-estimate.pdf',
          mimeType: 'application/pdf',
          size: 142_000,
        },
      ],
      headers: {},
      sizeBytes: 145_000,
    },

    // 21. Sent Thread
    {
      id: 'msg_sent_1',
      threadId: 'thr_sent_mentor',
      accountId: 'acc_work',
      from: { name: 'Alex Morgan', email: 'alex@northstar.dev' },
      to: [{ name: 'Devon Brooks', email: 'devon@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: 'Q1 Roadmap Priorities — Draft Notes',
      snippet:
        'Shared the top 3 performance targets for the mobile sync rewrite.',
      bodyText:
        'Hi Devon,\n\nHere are the top 3 priorities for Q1:\n1. Zero-latency local SQLite search\n2. On-device AI summarization via Apple Foundation Models & Gemini Nano\n3. Smart selective notifications\n\nTalk Monday!\nAlex',
      date: now - 2.3 * DAY,
      labelIds: ['SENT', 'lbl_work_eng'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: true,
      attachments: [],
      headers: {},
      sizeBytes: 1500,
    },

    // 22. Draft Thread
    {
      id: 'msg_draft_1',
      threadId: 'thr_draft_offsite',
      accountId: 'acc_work',
      from: { name: 'Alex Morgan', email: 'alex@northstar.dev' },
      to: [{ name: 'Elena Rostova', email: 'elena@northstar.dev' }],
      cc: [],
      bcc: [],
      subject: 'Draft: SFO Offsite Agenda Ideas',
      snippet:
        'Hey Elena, here are a few ideas for our Thursday afternoon workshop...',
      bodyText:
        'Hey Elena,\n\nHere are a few ideas for our Thursday afternoon workshop during the SFO trip:\n- Live benchmark of on-device LLM latency\n- Smart notification filter tuning session\n\nLet me refine the timing before sending.',
      date: now - 7 * HR,
      labelIds: ['DRAFT', 'lbl_work_eng'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: true,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 980,
    },

    // 23. Scheduled Send Thread
    {
      id: 'msg_sched_1',
      threadId: 'thr_scheduled_1',
      accountId: 'acc_personal',
      from: { name: 'Alex Morgan', email: 'alex.morgan@gmail.com' },
      to: [{ name: 'Bay Dental Care', email: 'appointments@baydental.example.com' }],
      cc: [],
      bcc: [],
      subject: 'Confirming Thursday 10:00 AM appointment',
      snippet: 'Hi team, confirming I will be there on Thursday morning at 10 AM.',
      bodyText:
        'Hi team,\n\nConfirming I will be there on Thursday morning at 10:00 AM.\n\nThanks,\nAlex',
      date: now - 1 * HR,
      scheduledAt: now + 18 * HR,
      labelIds: ['SCHEDULED', 'lbl_personal_health'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: {},
      sizeBytes: 760,
    },

    // 24. Archived (All Mail only)
    {
      id: 'msg_arch_only',
      threadId: 'thr_archived_lease',
      accountId: 'acc_personal',
      from: { name: 'Veritas Property Mgmt', email: 'docs@veritas.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Executed Lease Renewal Agreement 2026-2027',
      snippet: 'Attached is your countersigned lease agreement for your records.',
      bodyText:
        'Hello Alex,\n\nAttached is your countersigned lease agreement for 2026-2027. No further action needed.',
      date: now - 9 * DAY,
      labelIds: ['lbl_finance_receipts'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [
        {
          id: 'att_lease_pdf',
          filename: 'Lease-Renewal-2026.pdf',
          mimeType: 'application/pdf',
          size: 890_000,
        },
      ],
      headers: {},
      sizeBytes: 895_000,
    },

    // 25. Spam Thread
    {
      id: 'msg_spam_1',
      threadId: 'thr_spam_1',
      accountId: 'acc_personal',
      from: { name: 'Crypto Airdrop Desk', email: 'claim@airdrop-prize.invalid' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'Claim your unclaimed 4.2 BTC reward today!!',
      snippet: 'Click immediately to connect your wallet before expiration.',
      bodyText:
        'Congratulations! You were selected for an urgent crypto payout. Connect wallet now.',
      date: now - 2 * DAY,
      labelIds: ['SPAM'],
      isUnread: true,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: { precedence: 'bulk' },
      sizeBytes: 1200,
    },

    // 26. Trash Thread
    {
      id: 'msg_trash_1',
      threadId: 'thr_trash_1',
      accountId: 'acc_personal',
      from: { name: 'Old Gym Membership', email: 'info@metrofitness.example.com' },
      to: [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }],
      cc: [],
      bcc: [],
      subject: 'October Gym Class Schedule',
      snippet: 'Here is our outdated October studio schedule.',
      bodyText: 'Check out our October studio schedule.',
      date: now - 14 * DAY,
      labelIds: ['TRASH'],
      isUnread: false,
      isStarred: false,
      isImportant: false,
      isDraft: false,
      isSent: false,
      attachments: [],
      headers: { listUnsubscribe: '<mailto:unsub@metrofitness.example.com>' },
      sizeBytes: 2100,
    },
  ];

  const messages: Record<string, EmailMessage> = {};
  const byThread = new Map<string, EmailMessage[]>();

  for (const m of messagesList) {
    messages[m.id] = m;
    const arr = byThread.get(m.threadId) ?? [];
    arr.push(m);
    byThread.set(m.threadId, arr);
  }

  const threads: Record<string, EmailThread> = {};
  for (const [threadId, msgs] of byThread.entries()) {
    msgs.sort((a, b) => a.date - b.date);
    const labelSet = new Set<string>();
    const participantMap = new Map<string, { name: string; email: string }>();
    const cues = [];
    let isUnread = false;
    let isStarred = false;
    let isImportant = false;
    let hasAttachments = false;

    for (const m of msgs) {
      for (const l of m.labelIds) labelSet.add(l);
      participantMap.set(m.from.email.toLowerCase(), m.from);
      if (m.isUnread) isUnread = true;
      if (m.isStarred) isStarred = true;
      if (m.isImportant) isImportant = true;
      if (m.attachments.length > 0) hasAttachments = true;
      cues.push(...extractMagicCuesLocally(m));
    }

    const latest = msgs[msgs.length - 1];
    threads[threadId] = {
      id: threadId,
      accountId: latest.accountId,
      subject: msgs[0].subject,
      snippet: latest.snippet,
      lastMessageDate: latest.date,
      messageIds: msgs.map((m) => m.id),
      participants: Array.from(participantMap.values()),
      labelIds: Array.from(labelSet),
      isUnread,
      isStarred,
      isImportant,
      isMuted: false,
      snoozedUntil: threadId === 'thr_snoozed_tax' ? now + 20 * HR : undefined,
      hasAttachments,
      magicCues: cues,
      messageCount: msgs.length,
    };
  }

  const filters: GmailFilter[] = [
    {
      id: 'flt_travel_sfo',
      accountId: 'acc_personal',
      name: 'SFO Trip Auto-Label & Always Notify',
      enabled: true,
      criteria: {
        query: 'BA 285 OR "Hotel Kabuki" OR SFO',
      },
      action: {
        addLabelIds: ['lbl_travel_sfo'],
        star: false,
        neverSpam: true,
        notifyOverride: 'always',
      },
      createdAt: now - 10 * DAY,
      matchedCount: 3,
    },
    {
      id: 'flt_receipts',
      accountId: 'acc_personal',
      name: 'Auto-label Receipts & Bills',
      enabled: true,
      criteria: {
        from: 'receipts@stripe.com OR no-reply-aws@amazon.com',
      },
      action: {
        addLabelIds: ['lbl_finance_receipts'],
        neverSpam: true,
        notifyOverride: 'default',
      },
      createdAt: now - 15 * DAY,
      matchedCount: 2,
    },
    {
      id: 'flt_eng_pr',
      accountId: 'acc_work',
      name: 'Tag Northstar Engineering',
      enabled: true,
      criteria: {
        subject: 'Architecture OR #418 OR Incident',
      },
      action: {
        addLabelIds: ['lbl_work_eng'],
        markImportant: true,
      },
      createdAt: now - 7 * DAY,
      matchedCount: 3,
    },
  ];

  const vipSenders = [
    'elena@northstar.dev',
    'sam.rivera@gmail.com',
    'flightalerts@ba.com',
  ];

  const blockedSenders = ['spammer@phish-offers.invalid'];

  const affinities: Record<string, SenderAffinity> = {
    'sam.rivera@gmail.com': {
      email: 'sam.rivera@gmail.com',
      displayName: 'Sam Rivera',
      totalReceived: 12,
      totalOpened: 12,
      totalReplied: 9,
      totalStarred: 3,
      totalQuickArchived: 0,
      explicitWanted: 1,
      explicitUnwanted: 0,
      lastInteractionAt: now - 14 * MIN,
    },
    'elena@northstar.dev': {
      email: 'elena@northstar.dev',
      displayName: 'Elena Rostova',
      totalReceived: 24,
      totalOpened: 23,
      totalReplied: 16,
      totalStarred: 4,
      totalQuickArchived: 1,
      explicitWanted: 1,
      explicitUnwanted: 0,
      lastInteractionAt: now - 52 * MIN,
    },
    'hello@everlane.example.com': {
      email: 'hello@everlane.example.com',
      displayName: 'Everlane',
      totalReceived: 18,
      totalOpened: 1,
      totalReplied: 0,
      totalStarred: 0,
      totalQuickArchived: 15,
      explicitWanted: 0,
      explicitUnwanted: 1,
      lastInteractionAt: now - 2 * HR,
    },
  };

  // Pre-evaluate Smart Notification triage log for unread inbox threads so user sees transparent decisions immediately
  const notificationLog: NotificationDecision[] = [];
  const sampleMsgsToEvaluate = [
    'msg_sam_1',
    'msg_otp_1',
    'msg_arch_3',
    'msg_pd_1',
    'msg_promo_1',
    'msg_fedex_1',
    'msg_recruit_1',
    'msg_social_1',
    'msg_forum_1',
    'msg_promo_2',
  ];

  for (const mid of sampleMsgsToEvaluate) {
    const msg = messages[mid];
    const thr = threads[msg.threadId];
    const acc = accounts.find((a) => a.id === msg.accountId) ?? accounts[0];
    const userParticipated = thr.messageIds.some(
      (id) => messages[id]?.from.email.toLowerCase() === acc.email.toLowerCase()
    );
    const decision = evaluateEmailNotification(msg, thr, {
      accountEmail: acc.email,
      settings: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        quietHoursEnabled: false, // evaluate daytime baseline for seed showcase
      },
      vipSenders,
      blockedSenders,
      affinities,
      labels,
      magicCues: thr.magicCues,
      userParticipatedInThread: userParticipated,
      now: msg.date,
    });
    notificationLog.push(decision);
  }

  return {
    accounts,
    labels,
    threads,
    messages,
    filters,
    vipSenders,
    blockedSenders,
    affinities,
    notificationLog,
    settings: DEFAULT_APP_SETTINGS,
    notificationSettings: DEFAULT_NOTIFICATION_SETTINGS,
  };
}
