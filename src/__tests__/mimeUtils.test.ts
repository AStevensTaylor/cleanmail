import { describe, expect, it } from 'vitest';
import {
  buildRfc2822RawEmail,
  decodeBase64Url,
  encodeBase64Url,
  extractHeaders,
  formatAddressHeader,
  parseAddressHeader,
  parseGmailPayload,
} from '@/services/gmail/mimeUtils';

describe('mimeUtils', () => {
  it('round-trips UTF-8 strings cleanly with base64url without Buffer', () => {
    const text = 'Flight BA 285 ✈️ LHR → SFO — café & naïve résumé';
    const encoded = encodeBase64Url(text);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
    expect(decodeBase64Url(encoded)).toBe(text);
  });

  it('parses and formats email address headers', () => {
    const parsed = parseAddressHeader(
      '"Rivera, Sam" <sam.rivera@gmail.com>, elena@northstar.dev'
    );
    expect(parsed).toEqual([
      { name: 'Rivera, Sam', email: 'sam.rivera@gmail.com' },
      { name: 'elena', email: 'elena@northstar.dev' },
    ]);

    const formatted = formatAddressHeader(parsed);
    expect(formatted).toContain('"Rivera, Sam" <sam.rivera@gmail.com>');
    expect(formatted).toContain('elena <elena@northstar.dev>');
  });

  it('extracts nested multipart Gmail MIME payload text, html, and attachments', () => {
    const plain = encodeBase64Url('Hello plain world');
    const html = encodeBase64Url('<p>Hello <b>HTML</b> world</p>');
    const res = parseGmailPayload({
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', body: { data: plain } },
            { mimeType: 'text/html', body: { data: html } },
          ],
        },
        {
          partId: '2',
          mimeType: 'application/pdf',
          filename: 'boarding-pass.pdf',
          body: { attachmentId: 'att_1', size: 12345 },
        },
      ],
    });

    expect(res.bodyText).toBe('Hello plain world');
    expect(res.bodyHtml).toBe('<p>Hello <b>HTML</b> world</p>');
    expect(res.attachments).toHaveLength(1);
    expect(res.attachments[0].filename).toBe('boarding-pass.pdf');

    const { emailHeaders } = extractHeaders([
      { name: 'List-Unsubscribe', value: '<mailto:unsub@example.com>' },
      { name: 'Precedence', value: 'bulk' },
    ]);
    expect(emailHeaders.listUnsubscribe).toBe('<mailto:unsub@example.com>');
    expect(emailHeaders.precedence).toBe('bulk');
  });

  it('builds RFC 2822 raw email with reply headers', () => {
    const encoded = buildRfc2822RawEmail({
      from: { name: 'Alex Morgan', email: 'alex@northstar.dev' },
      to: [{ name: 'Elena Rostova', email: 'elena@northstar.dev' }],
      subject: 'Re: Architecture Review',
      bodyText: 'Looks good to me!',
      inReplyTo: '<arch-1@northstar.dev>',
      references: '<arch-1@northstar.dev>',
    });
    const decoded = decodeBase64Url(encoded);
    expect(decoded).toContain('From: Alex Morgan <alex@northstar.dev>');
    expect(decoded).toContain('To: Elena Rostova <elena@northstar.dev>');
    expect(decoded).toContain('In-Reply-To: <arch-1@northstar.dev>');
    expect(decoded).toContain('Looks good to me!');
  });
});
