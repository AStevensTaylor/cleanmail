import type { ConfigContext, ExpoConfig } from 'expo/config';

function toReversedGoogleClientIdScheme(clientId?: string): string | null {
  const trimmed = clientId?.trim();
  if (!trimmed) return null;
  const suffix = '.apps.googleusercontent.com';
  if (!trimmed.endsWith(suffix)) return null;
  const prefix = trimmed.slice(0, -suffix.length);
  return prefix ? `com.googleusercontent.apps.${prefix}` : null;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const baseSchemes = Array.isArray(config.scheme)
    ? config.scheme
    : config.scheme
      ? [config.scheme]
      : ['cleanmail'];

  const dynamicSchemes = [
    'com.cleanmail.app',
    toReversedGoogleClientIdScheme(
      process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID
    ),
    toReversedGoogleClientIdScheme(
      process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
    ),
  ].filter((s): s is string => Boolean(s));

  return {
    ...config,
    name: config.name ?? 'CleanMail',
    slug: config.slug ?? 'cleanmail',
    scheme: Array.from(new Set([...baseSchemes, ...dynamicSchemes])),
  };
};
