import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { NotificationDecision } from '@/types/mail';

export const NOTIFICATION_CATEGORY_MAIL = 'CLEANMAIL_MESSAGE';
export const CLEANMAIL_BACKGROUND_SYNC = 'CLEANMAIL_BACKGROUND_SYNC';

let configured = false;

if (Platform.OS !== 'web') {
  try {
    if (!TaskManager.isTaskDefined(CLEANMAIL_BACKGROUND_SYNC)) {
      TaskManager.defineTask(CLEANMAIL_BACKGROUND_SYNC, async () => {
        try {
          // Background task hook for snooze wake-ups & incremental OAuth sync when signed in
          return BackgroundTask.BackgroundTaskResult.Success;
        } catch {
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
      });
    }
  } catch {
    // Safe fallback if TaskManager is unavailable in tests or simulator
  }
}

export async function registerBackgroundSyncTask(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
      return false;
    }
    const isRegistered = await TaskManager.isTaskRegisteredAsync(
      CLEANMAIL_BACKGROUND_SYNC
    );
    if (!isRegistered) {
      await BackgroundTask.registerTaskAsync(CLEANMAIL_BACKGROUND_SYNC, {
        minimumInterval: 15,
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function configureNotifications(): Promise<void> {
  if (configured || Platform.OS === 'web') return;
  configured = true;

  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true,
        shouldSetBadge: true,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('urgent-mail', {
        name: 'Urgent Mail & Security Alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        lightColor: '#1A73E8',
      });
      await Notifications.setNotificationChannelAsync('important-mail', {
        name: 'Important Direct Mail',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
      await Notifications.setNotificationChannelAsync('smart-digest', {
        name: 'Smart Digest (Silent)',
        importance: Notifications.AndroidImportance.LOW,
      });
    }

    await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORY_MAIL, [
      {
        identifier: 'ARCHIVE',
        buttonTitle: 'Archive',
        options: { opensAppToForeground: false },
      },
      {
        identifier: 'MARK_READ',
        buttonTitle: 'Mark read',
        options: { opensAppToForeground: false },
      },
      {
        identifier: 'SNOOZE_1H',
        buttonTitle: 'Snooze 1h',
        options: { opensAppToForeground: false },
      },
    ]);
  } catch {
    // Safe fallback if running in limited environment
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.status === 'granted') return true;
    const next = await Notifications.requestPermissionsAsync();
    return next.status === 'granted';
  } catch {
    return false;
  }
}

export async function dispatchSmartNotification(
  decision: NotificationDecision
): Promise<{ deliveredToOS: boolean }> {
  if (!decision.shouldNotify) {
    return { deliveredToOS: false };
  }

  if (Platform.OS === 'web') {
    return { deliveredToOS: false };
  }

  try {
    await configureNotifications();
    const perms = await Notifications.getPermissionsAsync();
    if (perms.status !== 'granted') {
      return { deliveredToOS: false };
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title:
          decision.priority === 'urgent'
            ? `Urgent · ${decision.senderName}`
            : decision.senderName,
        subtitle: decision.subject,
        body: decision.aiPreview || decision.snippet || decision.reason,
        categoryIdentifier: NOTIFICATION_CATEGORY_MAIL,
        data: {
          threadId: decision.threadId,
          messageId: decision.messageId,
          accountId: decision.accountId,
        },
        ...(Platform.OS === 'android'
          ? { channelId: decision.channel }
          : {}),
      },
      trigger: null,
    });
    return { deliveredToOS: true };
  } catch {
    return { deliveredToOS: false };
  }
}
