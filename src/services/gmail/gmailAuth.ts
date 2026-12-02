import { Platform } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';

try {
  WebBrowser.maybeCompleteAuthSession();
} catch {
  // Ignore outside browser/app runtime
}

export const GOOGLE_DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

export const GMAIL_OAUTH_SCOPES = [
  'openid',
  'profile',
  'email',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.settings.basic',
];

export function getGoogleOAuthClientId(): string | undefined {
  if (Platform.OS === 'ios') {
    return process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined;
  }
  if (Platform.OS === 'android') {
    return process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || undefined;
  }
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || undefined;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(getGoogleOAuthClientId());
}

export function getReversedGoogleClientIdScheme(
  clientId?: string
): string | null {
  const trimmed = clientId?.trim();
  if (!trimmed) return null;
  const suffix = '.apps.googleusercontent.com';
  if (!trimmed.endsWith(suffix)) return null;
  const prefix = trimmed.slice(0, -suffix.length);
  return prefix ? `com.googleusercontent.apps.${prefix}` : null;
}

export function getGoogleRedirectUri(
  clientId = getGoogleOAuthClientId()
): string {
  if (Platform.OS === 'android' || Platform.OS === 'ios') {
    const reversedScheme = getReversedGoogleClientIdScheme(clientId);
    if (reversedScheme) {
      return `${reversedScheme}:/oauth2redirect/google`;
    }
    return 'com.cleanmail.app:/oauthredirect';
  }
  return AuthSession.makeRedirectUri({
    path: 'oauth2redirect',
  });
}

const TOKEN_PREFIX = 'cleanmail_oauth_';
const webMemoryTokens = new Map<string, string>();

export async function saveAccountTokens(
  accountId: string,
  tokens: {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: number;
  }
): Promise<void> {
  const payload = JSON.stringify(tokens);
  if (Platform.OS === 'web') {
    webMemoryTokens.set(`${TOKEN_PREFIX}${accountId}`, payload);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(`${TOKEN_PREFIX}${accountId}`, payload);
      }
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.setItemAsync(`${TOKEN_PREFIX}${accountId}`, payload);
}

export async function loadAccountTokens(accountId: string): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
} | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        raw = window.localStorage.getItem(`${TOKEN_PREFIX}${accountId}`);
      } else {
        raw = webMemoryTokens.get(`${TOKEN_PREFIX}${accountId}`) ?? null;
      }
    } else {
      raw = await SecureStore.getItemAsync(`${TOKEN_PREFIX}${accountId}`);
    }
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function clearAccountTokens(accountId: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      webMemoryTokens.delete(`${TOKEN_PREFIX}${accountId}`);
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(`${TOKEN_PREFIX}${accountId}`);
      }
    } else {
      await SecureStore.deleteItemAsync(`${TOKEN_PREFIX}${accountId}`);
    }
  } catch {
    // ignore
  }
}

export async function runGoogleOAuthPkce(): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}> {
  const clientId = getGoogleOAuthClientId();
  if (!clientId) {
    throw new Error(
      'Google OAuth Client ID is not configured in this build. Set EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID (or iOS/Web Client ID) in GitHub Secrets / .env and rebuild.'
    );
  }

  const redirectUri = getGoogleRedirectUri(clientId);
  const isNative = Platform.OS === 'android' || Platform.OS === 'ios';

  const request = new AuthSession.AuthRequest({
    clientId,
    scopes: GMAIL_OAUTH_SCOPES,
    redirectUri,
    usePKCE: isNative,
    responseType: isNative
      ? AuthSession.ResponseType.Code
      : AuthSession.ResponseType.Token,
    extraParams: isNative
      ? {
          access_type: 'offline',
          prompt: 'consent',
        }
      : {
          prompt: 'consent',
        },
  });

  const result = await request.promptAsync(GOOGLE_DISCOVERY);
  if (result.type !== 'success') {
    const errDetail =
      'params' in result && result.params?.error_description
        ? `: ${result.params.error_description}`
        : 'params' in result && result.params?.error
          ? `: ${result.params.error}`
          : '';
    throw new Error(
      result.type === 'cancel' || result.type === 'dismiss'
        ? 'Google sign-in was cancelled'
        : `Google sign-in failed${errDetail}`
    );
  }

  if (!isNative) {
    const accessToken = result.params?.access_token;
    if (!accessToken) {
      throw new Error('Google sign-in did not return an access token');
    }
    const expiresInRaw = result.params?.expires_in;
    return {
      accessToken,
      expiresIn: expiresInRaw ? Number(expiresInRaw) : undefined,
    };
  }

  const code = result.params?.code;
  if (!code) {
    throw new Error('Google sign-in did not return an authorization code');
  }

  const tokenRes = await AuthSession.exchangeCodeAsync(
    {
      clientId,
      code,
      redirectUri,
      extraParams: request.codeVerifier
        ? { code_verifier: request.codeVerifier }
        : undefined,
    },
    GOOGLE_DISCOVERY
  );

  return {
    accessToken: tokenRes.accessToken,
    refreshToken: tokenRes.refreshToken,
    expiresIn: tokenRes.expiresIn,
  };
}

export async function refreshGoogleAccessToken(
  refreshToken: string
): Promise<{ accessToken: string; expiresIn?: number }> {
  const clientId = getGoogleOAuthClientId();
  if (!clientId) {
    throw new Error('Google OAuth Client ID is missing');
  }
  const tokenRes = await AuthSession.refreshAsync(
    { clientId, refreshToken },
    GOOGLE_DISCOVERY
  );
  return {
    accessToken: tokenRes.accessToken,
    expiresIn: tokenRes.expiresIn,
  };
}
