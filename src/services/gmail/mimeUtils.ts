import {
  EmailAddress,
  EmailAttachment,
  EmailHeaders,
} from '@/types/mail';

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      const cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0 && i < bytes.length) {
      const b2 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      out += String.fromCharCode(
        ((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)
      );
    } else if ((b1 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const b4 = bytes[i++];
      const cp =
        ((b1 & 0x07) << 18) |
        ((b2 & 0x3f) << 12) |
        ((b3 & 0x3f) << 6) |
        (b4 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
    }
  }
  return out;
}

export function encodeBase64Url(input: string): string {
  const bytes = utf8ToBytes(input);
  let base64 = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;

    base64 += BASE64_CHARS[(triple >> 18) & 0x3f];
    base64 += BASE64_CHARS[(triple >> 12) & 0x3f];
    base64 += i + 1 < bytes.length ? BASE64_CHARS[(triple >> 6) & 0x3f] : '';
    base64 += i + 2 < bytes.length ? BASE64_CHARS[triple & 0x3f] : '';
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_');
}

export function decodeBase64Url(encoded: string): string {
  const clean = encoded.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  if (!clean) return '';

  const lookup = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_CHARS.length; i++) {
    lookup[BASE64_CHARS.charCodeAt(i)] = i;
  }

  const out: number[] = [];
  let buf = 0;
  let bits = 0;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code === 61 /* '=' */) break;
    const val = code < 256 ? lookup[code] : -1;
    if (val === -1) continue;
    buf = (buf << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }

  return bytesToUtf8(new Uint8Array(out));
}

export function parseAddressHeader(headerValue?: string): EmailAddress[] {
  if (!headerValue || !headerValue.trim()) return [];

  const parts: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < headerValue.length; i++) {
    const ch = headerValue[i];
    if (ch === '"') inQuotes = !inQuotes;
    if (ch === ',' && !inQuotes) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  const results: EmailAddress[] = [];
  for (const raw of parts) {
    const angleMatch = raw.match(/^(.*)<([^<>]+)>$/);
    if (angleMatch) {
      const name = angleMatch[1].replace(/^["'\s]+|["'\s]+$/g, '');
      const email = angleMatch[2].trim();
      if (email) {
        results.push({ name: name || email.split('@')[0], email });
      }
    } else {
      const email = raw.replace(/^["'\s<>]+|["'\s<>]+$/g, '');
      if (email.includes('@')) {
        results.push({ name: email.split('@')[0], email });
      }
    }
  }
  return results;
}

export function formatAddressHeader(addresses: EmailAddress[]): string {
  return addresses
    .map((a) => {
      if (!a.name || a.name === a.email) return a.email;
      const safeName = /[,<>"]/.test(a.name)
        ? `"${a.name.replace(/"/g, '\\"')}"`
        : a.name;
      return `${safeName} <${a.email}>`;
    })
    .join(', ');
}

export interface RawGmailHeader {
  name: string;
  value: string;
}

export interface RawGmailPayloadPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: RawGmailHeader[];
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: RawGmailPayloadPart[];
}

export function extractHeaders(headers: RawGmailHeader[] = []): {
  rawMap: Record<string, string>;
  emailHeaders: EmailHeaders;
} {
  const rawMap: Record<string, string> = {};
  for (const h of headers) {
    if (h.name) {
      rawMap[h.name.toLowerCase()] = h.value ?? '';
    }
  }
  return {
    rawMap,
    emailHeaders: {
      listUnsubscribe: rawMap['list-unsubscribe'],
      precedence: rawMap['precedence'],
      autoSubmitted: rawMap['auto-submitted'],
      xMailer: rawMap['x-mailer'],
      replyTo: rawMap['reply-to'],
      messageId: rawMap['message-id'],
      inReplyTo: rawMap['in-reply-to'],
      references: rawMap['references'],
    },
  };
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input;
  return input.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (full, entity: string) => {
      const lower = entity.toLowerCase();
      if (lower.startsWith('#x')) {
        const cp = parseInt(lower.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : full;
      }
      if (lower.startsWith('#')) {
        const cp = parseInt(lower.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : full;
      }
      return NAMED_HTML_ENTITIES[lower] ?? full;
    }
  );
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseGmailPayload(payload?: RawGmailPayloadPart): {
  bodyText: string;
  bodyHtml?: string;
  attachments: EmailAttachment[];
} {
  let bodyText = '';
  let bodyHtml: string | undefined;
  const attachments: EmailAttachment[] = [];

  function walk(part?: RawGmailPayloadPart) {
    if (!part) return;
    const mime = (part.mimeType || '').toLowerCase();

    if (part.filename && part.filename.trim().length > 0) {
      attachments.push({
        id: part.body?.attachmentId || part.partId || `att_${attachments.length}`,
        filename: part.filename,
        mimeType: mime || 'application/octet-stream',
        size: part.body?.size ?? 0,
        partId: part.partId,
      });
    } else if (mime === 'text/plain' && part.body?.data && !bodyText) {
      bodyText = decodeBase64Url(part.body.data);
    } else if (mime === 'text/html' && part.body?.data && !bodyHtml) {
      bodyHtml = decodeBase64Url(part.body.data);
    }

    if (part.parts) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  }

  walk(payload);

  if (!bodyText && bodyHtml) {
    bodyText = stripHtmlTags(bodyHtml);
  }

  return { bodyText, bodyHtml, attachments };
}

export interface Rfc2822Input {
  from: EmailAddress;
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  bodyText: string;
  inReplyTo?: string;
  references?: string;
}

export function buildRfc2822RawEmail(input: Rfc2822Input): string {
  const lines: string[] = [
    `From: ${formatAddressHeader([input.from])}`,
    `To: ${formatAddressHeader(input.to)}`,
  ];
  if (input.cc && input.cc.length > 0) {
    lines.push(`Cc: ${formatAddressHeader(input.cc)}`);
  }
  if (input.bcc && input.bcc.length > 0) {
    lines.push(`Bcc: ${formatAddressHeader(input.bcc)}`);
  }
  lines.push(`Subject: ${input.subject}`);
  if (input.inReplyTo) {
    lines.push(`In-Reply-To: ${input.inReplyTo}`);
  }
  if (input.references) {
    lines.push(`References: ${input.references}`);
  }
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: 8bit');
  lines.push('');
  lines.push(input.bodyText);

  return encodeBase64Url(lines.join('\r\n'));
}
