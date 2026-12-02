import { AppSettings, NotificationSettings } from '@/types/mail';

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
