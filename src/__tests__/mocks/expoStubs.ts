export const AndroidImportance = {
  DEFAULT: 3,
  HIGH: 4,
  LOW: 2,
};

export function setNotificationHandler(): void {}
export async function setNotificationChannelAsync(): Promise<void> {}
export async function setNotificationCategoryAsync(): Promise<void> {}
export async function getPermissionsAsync(): Promise<{ status: string }> {
  return { status: 'denied' };
}
export async function requestPermissionsAsync(): Promise<{ status: string }> {
  return { status: 'denied' };
}
export async function scheduleNotificationAsync(): Promise<string> {
  return 'stub-notification-id';
}

export const BackgroundTaskResult = {
  Success: 1,
  Failed: 2,
};

export const BackgroundTaskStatus = {
  Restricted: 1,
  Available: 2,
};

export async function getStatusAsync(): Promise<number> {
  return BackgroundTaskStatus.Restricted;
}
export async function registerTaskAsync(): Promise<void> {}
export function isTaskDefined(): boolean {
  return false;
}
export function defineTask(): void {}
export async function isTaskRegisteredAsync(): Promise<boolean> {
  return false;
}

export function maybeCompleteAuthSession(): void {}
export function makeRedirectUri(): string {
  return 'cleanmail://oauth2redirect';
}
export const ResponseType = { Code: 'code' };
export class AuthRequest {
  codeVerifier?: string;
  async promptAsync(): Promise<{ type: string; params?: Record<string, string> }> {
    return { type: 'dismiss' };
  }
}
export async function exchangeCodeAsync(): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}> {
  return { accessToken: '' };
}
export async function refreshAsync(): Promise<{
  accessToken: string;
  expiresIn?: number;
}> {
  return { accessToken: '' };
}

export async function setItemAsync(): Promise<void> {}
export async function getItemAsync(): Promise<string | null> {
  return null;
}
export async function deleteItemAsync(): Promise<void> {}
