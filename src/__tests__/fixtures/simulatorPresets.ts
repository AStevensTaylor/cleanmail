import { EmailMessage } from '@/types/mail';

export interface IncomingSimulatorPreset {
  id: string;
  label: string;
  description: string;
  expectedOutcome: 'notify_urgent' | 'notify_important' | 'silence';
  buildMessage: (accountId: string, accountEmail: string, now: number) => {
    message: EmailMessage;
    targetThreadId?: string;
  };
}

export const SIMULATOR_PRESETS: IncomingSimulatorPreset[] = [
  {
    id: 'sim_flight_gate',
    label: 'Flight Gate Change (BA 285)',
    description: 'Urgent travel alert: gate change + 25m delay on upcoming SFO flight',
    expectedOutcome: 'notify_urgent',
    buildMessage: (accountId, accountEmail, now) => ({
      targetThreadId: 'thr_ba_flight',
      message: {
        id: `msg_sim_flight_${now}`,
        threadId: 'thr_ba_flight',
        accountId,
        from: {
          name: 'British Airways Alerts',
          email: 'flightalerts@ba.com',
        },
        to: [{ name: 'Alex Morgan', email: accountEmail }],
        cc: [],
        bcc: [],
        subject: 'Urgent Update: Flight BA 285 LHR -> SFO Gate C54 (Delayed 25 mins)',
        snippet:
          'Flight BA 285 LHR to SFO now departs from Terminal 5 Gate C54. Delayed by 25 mins. Booking ref XK7P9M.',
        bodyText:
          'Important flight update for Alex Morgan.\n\nFlight BA 285 (LHR -> SFO) on Dec 5 is delayed by 25 minutes and has moved to Terminal 5, Gate C54.\n\nBooking ref: XK7P9M.\nEstimated arrival at SFO: 14:55.\n\nPlease arrive at the gate 30 minutes before boarding.',
        date: now,
        labelIds: ['INBOX', 'UNREAD', 'IMPORTANT', 'CATEGORY_UPDATES'],
        isUnread: true,
        isStarred: false,
        isImportant: true,
        isDraft: false,
        isSent: false,
        attachments: [],
        headers: {},
        sizeBytes: 2400,
      },
    }),
  },
  {
    id: 'sim_2fa_code',
    label: '2FA Security Login Code',
    description: 'One-time 6-digit login verification code from GitHub Security',
    expectedOutcome: 'notify_urgent',
    buildMessage: (accountId, accountEmail, now) => ({
      message: {
        id: `msg_sim_2fa_${now}`,
        threadId: `thr_sim_2fa_${now}`,
        accountId,
        from: {
          name: 'GitHub Security',
          email: 'noreply@github.com',
        },
        to: [{ name: 'Alex Morgan', email: accountEmail }],
        cc: [],
        bcc: [],
        subject: '[GitHub] Your verification code is 739204',
        snippet:
          'Use security code 739204 to approve sign-in from a new Linux workstation. Expires in 10 minutes.',
        bodyText:
          'Hi Alex,\n\nA sign-in attempt requires verification.\n\nYour 2FA verification code: 739204\n\nThis code expires in 10 minutes. If this was not you, secure your account immediately.',
        date: now,
        labelIds: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
        isUnread: true,
        isStarred: false,
        isImportant: false,
        isDraft: false,
        isSent: false,
        attachments: [],
        headers: {},
        sizeBytes: 1850,
      },
    }),
  },
  {
    id: 'sim_teammate_reply',
    label: 'Teammate Direct Question',
    description: 'Direct reply from Elena Rostova asking for sign-off on today’s release',
    expectedOutcome: 'notify_important',
    buildMessage: (accountId, accountEmail, now) => ({
      targetThreadId: 'thr_arch_review',
      message: {
        id: `msg_sim_team_${now}`,
        threadId: 'thr_arch_review',
        accountId,
        from: {
          name: 'Elena Rostova',
          email: 'elena@northstar.dev',
        },
        to: [{ name: 'Alex Morgan', email: accountEmail }],
        cc: [],
        bcc: [],
        subject: 'Re: SQLite Sync Engine Architecture Review',
        snippet:
          'Quick question before EOD: can we ship the incremental historyId sync flag today?',
        bodyText:
          'Hey Alex,\n\nQuick question before EOD: can we ship the incremental historyId sync flag today, or do you want another pass on the retry backoff first?\n\nThanks!\nElena',
        date: now,
        labelIds: ['INBOX', 'UNREAD', 'IMPORTANT'],
        isUnread: true,
        isStarred: false,
        isImportant: true,
        isDraft: false,
        isSent: false,
        attachments: [],
        headers: {},
        sizeBytes: 1920,
      },
    }),
  },
  {
    id: 'sim_flash_promo',
    label: '50% OFF Retail Flash Sale',
    description: 'Promotional marketing blast with List-Unsubscribe (should be silenced)',
    expectedOutcome: 'silence',
    buildMessage: (accountId, accountEmail, now) => ({
      message: {
        id: `msg_sim_promo_${now}`,
        threadId: `thr_sim_promo_${now}`,
        accountId,
        from: {
          name: 'Nordic Gear Deals',
          email: 'deals@nordicgear.example.com',
        },
        to: [{ name: 'Alex Morgan', email: accountEmail }],
        cc: [],
        bcc: [],
        subject: '🔥 50% OFF Weekend Flash Sale — Ends Tonight!',
        snippet:
          'Use promo code SAVE50 for 50% off jackets, packs, and camp gear. Limited time exclusive offer!',
        bodyText:
          'WEEKEND FLASH SALE!\n\nTake 50% off sitewide with promo code SAVE50. Limited time exclusive offer — shop now before stock runs out!\n\nUnsubscribe here anytime.',
        date: now,
        labelIds: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
        isUnread: true,
        isStarred: false,
        isImportant: false,
        isDraft: false,
        isSent: false,
        attachments: [],
        headers: {
          listUnsubscribe: '<mailto:unsubscribe@nordicgear.example.com>',
          precedence: 'bulk',
        },
        sizeBytes: 9400,
      },
    }),
  },
  {
    id: 'sim_newsletter',
    label: 'Weekly SaaS Newsletter',
    description: 'Automated digest email with bulk headers (should stay silent)',
    expectedOutcome: 'silence',
    buildMessage: (accountId, accountEmail, now) => ({
      message: {
        id: `msg_sim_news_${now}`,
        threadId: `thr_sim_news_${now}`,
        accountId,
        from: {
          name: 'CloudMetrics Weekly',
          email: 'newsletter@cloudmetrics.example.io',
        },
        to: [{ name: 'Alex Morgan', email: accountEmail }],
        cc: [],
        bcc: [],
        subject: 'CloudMetrics Digest: 7 Observability Trends for Q1',
        snippet:
          'Top stories from the CloudMetrics blog this week plus upcoming webinar invites.',
        bodyText:
          'Welcome to this week’s CloudMetrics Digest.\n\n1. OpenTelemetry collector tuning\n2. Dashboard tips for distributed traces\n3. Join our upcoming Thursday webinar\n\nManage preferences or unsubscribe.',
        date: now,
        labelIds: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'],
        isUnread: true,
        isStarred: false,
        isImportant: false,
        isDraft: false,
        isSent: false,
        attachments: [],
        headers: {
          listUnsubscribe: '<https://cloudmetrics.example.io/unsubscribe>',
          precedence: 'list',
        },
        sizeBytes: 6400,
      },
    }),
  },
];
