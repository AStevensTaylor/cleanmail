import { describe, expect, it } from 'vitest';
import {
  getGoogleRedirectUri,
  getReversedGoogleClientIdScheme,
} from '@/services/gmail/gmailAuth';

describe('gmailAuth redirect URI helpers', () => {
  it('converts a Google OAuth client ID into its reversed custom URI scheme', () => {
    expect(
      getReversedGoogleClientIdScheme(
        '1234567890-abc123def.apps.googleusercontent.com'
      )
    ).toBe('com.googleusercontent.apps.1234567890-abc123def');

    expect(getReversedGoogleClientIdScheme('')).toBeNull();
    expect(getReversedGoogleClientIdScheme('not-a-google-id')).toBeNull();
  });

  it('produces a valid redirect URI', () => {
    const uri = getGoogleRedirectUri(
      '1234567890-abc123def.apps.googleusercontent.com'
    );
    expect(uri).toContain('oauth2redirect');
  });
});
