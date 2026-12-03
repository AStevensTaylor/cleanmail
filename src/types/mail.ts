export type SystemLabelId =
  | 'INBOX'
  | 'STARRED'
  | 'SNOOZED'
  | 'IMPORTANT'
  | 'SENT'
  | 'SCHEDULED'
  | 'OUTBOX'
  | 'DRAFT'
  | 'ALL'
  | 'SPAM'
  | 'TRASH'
  | 'UNREAD'
  | 'CATEGORY_PERSONAL'
  | 'CATEGORY_SOCIAL'
  | 'CATEGORY_UPDATES'
  | 'CATEGORY_FORUMS'
  | 'CATEGORY_PROMOTIONS';

export type MailboxViewId = 'ALL_INBOXES' | 'PRIMARY' | SystemLabelId | (string & {});

export type LabelNotifyOverride = 'default' | 'always' | 'never';

export interface GmailLabelColor {
  backgroundColor: string;
  textColor: string;
}

export interface GmailLabel {
  id: string;
  accountId: string;
  name: string;
  type: 'system' | 'user';
  color?: GmailLabelColor;
  labelListVisibility?: 'labelShow' | 'labelShowIfUnread' | 'labelHide';
  messageListVisibility?: 'show' | 'hide';
  notifyOverride?: LabelNotifyOverride;
}

export interface LabelTreeNode {
  id: string;
  label: GmailLabel;
  segment: string;
  fullPath: string;
  depth: number;
  directUnread: number;
  totalUnread: number;
  children: LabelTreeNode[];
}

export interface EmailAddress {
  name: string;
  email: string;
}

export interface EmailAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  partId?: string;
}

export interface EmailHeaders {
  listUnsubscribe?: string;
  precedence?: string;
  autoSubmitted?: string;
  xMailer?: string;
  replyTo?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string;
}

export interface EmailMessage {
  id: string;
  threadId: string;
  accountId: string;
  from: EmailAddress;
  to: EmailAddress[];
  cc: EmailAddress[];
  bcc: EmailAddress[];
  subject: string;
  snippet: string;
  bodyText: string;
  bodyHtml?: string;
  date: number;
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
  isImportant: boolean;
  isDraft: boolean;
  isSent: boolean;
  scheduledAt?: number;
  bodyLoaded?: boolean;
  attachments: EmailAttachment[];
  headers: EmailHeaders;
  sizeBytes: number;
}

export type MagicCueType =
  | 'flight'
  | 'hotel'
  | 'package'
  | 'event'
  | 'otp'
  | 'bill'
  | 'reservation'
  | 'deadline';

export interface MagicCueEntity {
  id: string;
  type: MagicCueType;
  title: string;
  subtitle: string;
  sourceThreadId: string;
  sourceMessageId: string;
  sourceSender: string;
  extractedAt: number;
  eventDateText?: string;
  eventTimestamp?: number;
  confirmationCode?: string;
  copyValue?: string;
  location?: string;
  amount?: string;
  statusBadge?: string;
  isUrgent?: boolean;
  actionUrl?: string;
  actionLabel?: string;
  keywords: string[];
  metadata: Record<string, string>;
}

export interface MagicCueSuggestion {
  id: string;
  entity: MagicCueEntity;
  reason: string;
  insertText: string;
  confidence: number;
}

export type AIProviderKind = 'apple' | 'android' | 'llama' | 'heuristic';

export type ThreadSentiment = 'urgent' | 'action-needed' | 'informational' | 'fyi';

export interface ThreadSummary {
  tldr: string;
  bullets: string[];
  actionItems: string[];
  sentiment: ThreadSentiment;
  provider: AIProviderKind;
  generatedAt: number;
  messageCountAtGeneration: number;
}

export interface EmailThread {
  id: string;
  accountId: string;
  historyId?: string;
  subject: string;
  snippet: string;
  lastMessageDate: number;
  messageIds: string[];
  participants: EmailAddress[];
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
  isImportant: boolean;
  isMuted: boolean;
  snoozedUntil?: number;
  hasAttachments: boolean;
  summary?: ThreadSummary;
  magicCues: MagicCueEntity[];
  messageCount: number;
}

export interface FilterCriteria {
  from?: string;
  to?: string;
  subject?: string;
  query?: string;
  negatedQuery?: string;
  hasAttachment?: boolean;
  size?: number;
  sizeComparison?: 'larger' | 'smaller';
}

export interface FilterAction {
  addLabelIds?: string[];
  removeLabelIds?: string[];
  skipInbox?: boolean;
  markAsRead?: boolean;
  star?: boolean;
  markImportant?: boolean;
  neverSpam?: boolean;
  deleteIt?: boolean;
  category?:
    | 'CATEGORY_PERSONAL'
    | 'CATEGORY_SOCIAL'
    | 'CATEGORY_UPDATES'
    | 'CATEGORY_FORUMS'
    | 'CATEGORY_PROMOTIONS';
  notifyOverride?: LabelNotifyOverride;
}

export interface GmailFilter {
  id: string;
  accountId: string;
  name?: string;
  enabled: boolean;
  criteria: FilterCriteria;
  action: FilterAction;
  createdAt: number;
  matchedCount?: number;
}

export interface Account {
  id: string;
  email: string;
  displayName: string;
  avatarColor: string;
  mode: 'oauth';
  accessToken?: string;
  refreshToken?: string;
  tokenExpiresAt?: number;
  lastSyncedAt?: number;
  historyId?: string;
  fullSyncComplete?: boolean;
  fullSyncPageToken?: string;
  syncedThreadsCount?: number;
  totalThreadsEstimate?: number;
}

export interface SenderAffinity {
  email: string;
  displayName?: string;
  totalReceived: number;
  totalOpened: number;
  totalReplied: number;
  totalStarred: number;
  totalQuickArchived: number;
  explicitWanted: number;
  explicitUnwanted: number;
  lastInteractionAt: number;
}

export interface AICapabilities {
  activeProvider: AIProviderKind;
  preferredProvider: AIProviderKind | 'auto';
  appleAvailable: boolean;
  appleReason?: string;
  androidAvailable: boolean;
  androidReason?: string;
  llamaAvailable: boolean;
  llamaDownloadedModels: string[];
  activeLlamaModelPath?: string;
  llamaReason?: string;
  platform: string;
}

export interface LlamaCatalogModel {
  id: string;
  name: string;
  repoFile: string;
  sizeLabel: string;
  ramRecommendation: string;
  description: string;
}

export type NotificationMode = 'smart' | 'vip_urgent' | 'primary_only' | 'all' | 'off';

export type NotificationPriority = 'urgent' | 'important' | 'digest' | 'silent';

export interface NotificationSignal {
  label: string;
  delta: number;
  kind: 'positive' | 'negative' | 'neutral';
}

export interface NotificationDecision {
  id: string;
  messageId: string;
  threadId: string;
  accountId: string;
  senderEmail: string;
  senderName: string;
  subject: string;
  snippet: string;
  receivedAt: number;
  shouldNotify: boolean;
  priority: NotificationPriority;
  score: number;
  channel: 'urgent-mail' | 'important-mail' | 'smart-digest' | 'silent';
  reason: string;
  aiPreview?: string;
  signals: NotificationSignal[];
  userFeedback?: 'wanted' | 'unwanted';
  heldByQuietHours?: boolean;
}

export interface NotificationSettings {
  mode: NotificationMode;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // HH:mm
  quietHoursEnd: string;   // HH:mm
  allowVipBreakthrough: boolean;
  allowUrgentBreakthrough: boolean;
  notifyCategories: {
    primary: boolean;
    updates: boolean;
    social: boolean;
    forums: boolean;
    promotions: boolean;
  };
  useOnDeviceAITieBreaker: boolean;
}

export type SwipeAction =
  | 'archive'
  | 'delete'
  | 'toggle_read'
  | 'snooze'
  | 'move'
  | 'none';

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  inboxCategoriesEnabled: boolean;
  enabledCategories: {
    social: boolean;
    updates: boolean;
    forums: boolean;
    promotions: boolean;
  };
  swipeLeft: SwipeAction;
  swipeRight: SwipeAction;
  undoSendDelaySeconds: 5 | 10 | 20;
  blockRemoteImages: boolean;
  aiPreferredProvider: AIProviderKind | 'auto';
  autoSummarizeThreads: boolean;
  magicCueEnabled: boolean;
  activeLlamaModelPath?: string;
}

export interface SearchFilterChips {
  from?: string;
  hasAttachment?: boolean;
  isUnread?: boolean;
  label?: string;
  dateRange?: '7d' | '30d' | '1y';
  hasCue?: boolean;
}

export interface UndoAction {
  id: string;
  label: string;
  expiresAt: number;
  restoreSnapshot: {
    threads: Record<string, EmailThread>;
    messages: Record<string, EmailMessage>;
  };
}

export interface ComposeDraft {
  draftMessageId?: string;
  threadId?: string;
  mode: 'new' | 'reply' | 'replyAll' | 'forward' | 'draft';
  accountId: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  bodyText: string;
  attachments: EmailAttachment[];
  scheduledAt?: number;
}
