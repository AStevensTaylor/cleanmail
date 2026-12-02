import { z } from 'zod';
import {
  AIProviderKind,
  EmailThread,
  FilterAction,
  FilterCriteria,
  GmailLabel,
} from '@/types/mail';
import { parseGmailQuery, QueryAtom, QueryClause } from '@/services/search/gmailQueryParser';

export interface KnownContactHint {
  name: string;
  email: string;
}

export interface NaturalLanguageContext {
  labels: GmailLabel[];
  contacts: KnownContactHint[];
  now?: number;
}

export interface NaturalLanguageSearchResult {
  originalText: string;
  gmailQuery: string;
  explanation: string;
  provider: AIProviderKind;
  usedAI: boolean;
}

export interface NaturalLanguageFilterResult {
  originalText: string;
  name: string;
  criteria: FilterCriteria;
  action: FilterAction;
  explanation: string;
  provider: AIProviderKind;
  suggestedNewLabelName?: string;
}

export const NLSearchAiSchema = z.object({
  gmailQuery: z.string().min(1).max(300),
  explanation: z.string().min(2).max(160).optional(),
});

export const NLFilterAiSchema = z.object({
  name: z.string().max(80).optional(),
  criteria: z
    .object({
      from: z.string().optional(),
      to: z.string().optional(),
      subject: z.string().optional(),
      query: z.string().optional(),
      negatedQuery: z.string().optional(),
      hasAttachment: z.boolean().optional(),
    })
    .default({}),
  action: z
    .object({
      skipInbox: z.boolean().optional(),
      markAsRead: z.boolean().optional(),
      star: z.boolean().optional(),
      markImportant: z.boolean().optional(),
      neverSpam: z.boolean().optional(),
      deleteIt: z.boolean().optional(),
      labelName: z.string().optional(),
      category: z
        .enum([
          'CATEGORY_PERSONAL',
          'CATEGORY_SOCIAL',
          'CATEGORY_UPDATES',
          'CATEGORY_FORUMS',
          'CATEGORY_PROMOTIONS',
        ])
        .optional(),
      notifyOverride: z.enum(['default', 'always', 'never']).optional(),
    })
    .default({}),
  explanation: z.string().max(160).optional(),
});

const OPERATOR_REGEX =
  /\b(from|to|cc|bcc|subject|label|in|category|is|has|filename|older_than|newer_than|before|after|larger|smaller):/i;

const NL_CUES_REGEX =
  /\b(today|yesterday|last\s+(?:week|month|year|\d+\s*(?:day|days|week|weeks|month|months|year|years))|this\s+(?:week|month|year)|past\s+\d+|older\s+than|newer\s+than|before\s+\d|after\s+\d|since\s+\d|sent\s+by|emailed\s+by|from\s+\S+|to\s+\S+|unread|already\s+read|starred|flagged|important|muted|attachments?|attached|with\s+files?|pdfs?|spreadsheets?|excel|xlsx|csv|images?|photos?|pictures?|promos|promotions|updates|social|forums|spam|trash|drafts?|without\s+\S+|excluding\s+\S+|\bnot\s+\S+|labeled\s+\S+|tagged\s+\S+|larger\s+than|bigger\s+than|smaller\s+than|in\s+(?:sent|trash|spam|drafts?))\b/i;

const CONTACT_STOP_WORDS = new Set([
  'last',
  'this',
  'past',
  'today',
  'yesterday',
  'before',
  'after',
  'since',
  'older',
  'newer',
  'with',
  'without',
  'not',
  'no',
  'excluding',
  'about',
  'regarding',
  'concerning',
  'on',
  'for',
  'in',
  'under',
  'labeled',
  'tagged',
  'unread',
  'read',
  'starred',
  'flagged',
  'important',
  'muted',
  'larger',
  'bigger',
  'smaller',
  'over',
  'and',
  'or',
  'that',
  'which',
  'containing',
  'as',
  'into',
]);

const TOPIC_STOP_WORDS = new Set([
  'find',
  'show',
  'me',
  'all',
  'my',
  'the',
  'a',
  'an',
  'any',
  'every',
  'emails',
  'email',
  'messages',
  'message',
  'mail',
  'mails',
  'threads',
  'thread',
  'about',
  'regarding',
  'concerning',
  'related',
  'relating',
  'that',
  'which',
  'are',
  'is',
  'were',
  'was',
  'be',
  'with',
  'without',
  'having',
  'containing',
  'have',
  'has',
  'please',
  'search',
  'for',
  'look',
  'up',
  'get',
  'from',
  'to',
  'in',
  'on',
  'at',
  'of',
  'and',
  'or',
  'by',
  'not',
  'only',
  'just',
  'anything',
  'everything',
  'when',
  'if',
  'matches',
  'matching',
  'it',
  'them',
  'then',
  'as',
]);

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const CATEGORY_MAP: Record<string, string> = {
  primary: 'CATEGORY_PERSONAL',
  personal: 'CATEGORY_PERSONAL',
  social: 'CATEGORY_SOCIAL',
  updates: 'CATEGORY_UPDATES',
  forums: 'CATEGORY_FORUMS',
  promotions: 'CATEGORY_PROMOTIONS',
  promos: 'CATEGORY_PROMOTIONS',
};

const CATEGORY_QUERY_MAP: Record<string, string> = {
  primary: 'primary',
  personal: 'primary',
  social: 'social',
  updates: 'updates',
  forums: 'forums',
  promotions: 'promotions',
  promos: 'promotions',
};

function toIsoDateUTC(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function durationUnitChar(unitWord: string): 'd' | 'w' | 'm' | 'y' {
  const u = unitWord.toLowerCase();
  if (u.startsWith('w')) return 'w';
  if (u.startsWith('m')) return 'm';
  if (u.startsWith('y')) return 'y';
  return 'd';
}

export function looksLikeNaturalLanguage(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return false;
  if (OPERATOR_REGEX.test(trimmed)) return false;

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  if (NL_CUES_REGEX.test(trimmed)) return true;
  return words.length >= 4;
}

export function collectContactHints(
  threads: Record<string, EmailThread> | EmailThread[],
  queryHint?: string,
  limit = 20
): KnownContactHint[] {
  const list = Array.isArray(threads) ? threads : Object.values(threads);
  const byEmail = new Map<string, KnownContactHint>();

  for (const thr of list) {
    for (const p of thr.participants ?? []) {
      const email = p.email?.trim();
      if (!email || email.toLowerCase() === 'unknown@example.com') continue;
      const lower = email.toLowerCase();
      const existing = byEmail.get(lower);
      if (!existing || (!existing.name && p.name)) {
        byEmail.set(lower, {
          name: (p.name || email.split('@')[0]).trim(),
          email,
        });
      }
    }
  }

  const all = Array.from(byEmail.values());
  if (!queryHint?.trim()) {
    return all.slice(0, limit);
  }

  const queryTokens = queryHint
    .toLowerCase()
    .split(/[^a-z0-9@._+-]+/)
    .filter((t) => t.length >= 2 && !TOPIC_STOP_WORDS.has(t));

  if (queryTokens.length === 0) {
    return all.slice(0, limit);
  }

  const scored = all.map((c, idx) => {
    const nameLower = c.name.toLowerCase();
    const emailLower = c.email.toLowerCase();
    const localPart = emailLower.split('@')[0] ?? '';
    let score = 0;
    for (const tok of queryTokens) {
      if (nameLower === tok || localPart === tok || emailLower === tok) {
        score += 20;
      } else if (
        nameLower.split(/\s+/).some((w) => w.startsWith(tok)) ||
        localPart.startsWith(tok)
      ) {
        score += 12;
      } else if (nameLower.includes(tok) || emailLower.includes(tok)) {
        score += 5;
      }
    }
    return { c, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, limit).map((s) => s.c);
}

export function resolveContactToken(
  rawCandidate: string,
  contacts: KnownContactHint[]
): string {
  const cleaned = rawCandidate.trim().replace(/^["']|["']$/g, '').replace(/[.,;!?]+$/, '');
  if (!cleaned) return '';

  if (cleaned.includes('@') || /\.[a-z]{2,}$/i.test(cleaned)) {
    return cleaned.toLowerCase();
  }

  const needle = cleaned.toLowerCase();
  const exact = contacts.find(
    (c) =>
      c.email.toLowerCase() === needle || c.name.toLowerCase() === needle
  );
  if (exact) return exact.email;

  const wordOrPrefix = contacts.find((c) => {
    const nameWords = c.name.toLowerCase().split(/\s+/);
    const local = c.email.toLowerCase().split('@')[0] ?? '';
    return (
      nameWords.some((w) => w === needle || w.startsWith(needle)) ||
      local.startsWith(needle)
    );
  });
  if (wordOrPrefix) return wordOrPrefix.email;

  return cleaned;
}

export function matchUserLabel(
  rawTarget: string,
  labels: GmailLabel[]
): GmailLabel | undefined {
  const needle = rawTarget
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, '')
    .replace(/[.,;!?]+$/, '');
  if (!needle) return undefined;

  const userLabels = labels.filter((l) => l.type === 'user');
  return (
    userLabels.find(
      (l) => l.name.toLowerCase() === needle || l.id.toLowerCase() === needle
    ) ??
    userLabels.find(
      (l) => l.name.split('/').pop()?.trim().toLowerCase() === needle
    ) ??
    userLabels.find((l) => l.name.toLowerCase().includes(needle))
  );
}

function formatLabelOperatorValue(nameOrId: string): string {
  return /\s/.test(nameOrId) ? `"${nameOrId}"` : nameOrId;
}

function consumeContactPhrase(
  textAfterKeyword: string
): { rawPhrase: string; consumedLength: number } {
  const trimmedStart = textAfterKeyword.match(/^(\s*)(.*)$/);
  const leadingWs = trimmedStart?.[1]?.length ?? 0;
  const rest = trimmedStart?.[2] ?? '';

  if (rest.startsWith('"')) {
    const closeIdx = rest.indexOf('"', 1);
    if (closeIdx > 1) {
      return {
        rawPhrase: rest.slice(1, closeIdx),
        consumedLength: leadingWs + closeIdx + 1,
      };
    }
  }

  const wordMatches = [...rest.matchAll(/([^\s,;]+)/g)];
  const kept: string[] = [];
  let endOffset = 0;

  for (const m of wordMatches) {
    const rawWord = m[1];
    const cleanWord = rawWord.replace(/[.,;!?]+$/, '');
    const lower = cleanWord.toLowerCase();
    if (!cleanWord) break;

    if (kept.length > 0 && CONTACT_STOP_WORDS.has(lower)) {
      break;
    }
    if (kept.length === 0 && (TOPIC_STOP_WORDS.has(lower) || CONTACT_STOP_WORDS.has(lower))) {
      break;
    }
    kept.push(cleanWord);
    endOffset = (m.index ?? 0) + rawWord.length;

    // Stop after single email/@domain or max 2 words for a human name
    if (cleanWord.includes('@') || kept.length >= 2) {
      break;
    }
    if (rawWord.endsWith(',') || rawWord.endsWith(';')) {
      break;
    }
  }

  return {
    rawPhrase: kept.join(' '),
    consumedLength: kept.length > 0 ? leadingWs + endOffset : 0,
  };
}

function extractAddressClauses(
  working: string,
  keywordPattern: RegExp,
  operatorPrefix: 'from' | 'to',
  contacts: KnownContactHint[],
  allowOrList = false
): { working: string; values: string[] } {
  let next = working;
  const values: string[] = [];

  while (true) {
    const match = keywordPattern.exec(next);
    if (!match) break;

    const matchStart = match.index;
    const afterStart = matchStart + match[0].length;
    const afterText = next.slice(afterStart);

    // Handle "from Alice or Bob" or "from @a.com or @b.com"
    const orMatch = allowOrList
      ? afterText.match(
          /^\s*(@?[a-zA-Z0-9._+-]+)\s+or\s+(@?[a-zA-Z0-9._+-]+)/i
        )
      : null;

    if (
      orMatch &&
      !CONTACT_STOP_WORDS.has(orMatch[1].toLowerCase()) &&
      !CONTACT_STOP_WORDS.has(orMatch[2].toLowerCase())
    ) {
      const r1 = resolveContactToken(orMatch[1], contacts);
      const r2 = resolveContactToken(orMatch[2], contacts);
      if (r1) values.push(r1);
      if (r2) values.push(r2);
      next = `${next.slice(0, matchStart)} , ${next.slice(afterStart + orMatch[0].length)}`;
      continue;
    }

    const { rawPhrase, consumedLength } = consumeContactPhrase(afterText);
    if (!rawPhrase) break;

    const resolved = resolveContactToken(rawPhrase, contacts);
    if (resolved) {
      values.push(resolved);
    }
    next = `${next.slice(0, matchStart)} , ${next.slice(afterStart + consumedLength)}`;
  }

  // Silence unused operatorPrefix warning cleanly while keeping signature expressive
  void operatorPrefix;
  return { working: next, values };
}

export function parseNaturalLanguageSearchLocally(
  rawText: string,
  ctx: NaturalLanguageContext
): NaturalLanguageSearchResult {
  const originalText = rawText.trim();
  const now = ctx.now ?? Date.now();
  const tokens: string[] = [];
  const summaryParts: string[] = [];

  if (!originalText) {
    return {
      originalText,
      gmailQuery: '',
      explanation: '',
      provider: 'heuristic',
      usedAI: false,
    };
  }

  let working = ` ${originalText} `;

  // 1. Negated categories / mailboxes / attachments / senders
  working = working.replace(
    /\b(?:not|no|without|excluding)\s+(?:in\s+)?(?:the\s+)?(promotions|promos|social|updates|forums|spam|trash)\b/gi,
    (_m, target: string) => {
      const lower = target.toLowerCase();
      if (lower === 'spam') {
        tokens.push('-in:spam');
        summaryParts.push('Excluding Spam');
      } else if (lower === 'trash') {
        tokens.push('-in:trash');
        summaryParts.push('Excluding Trash');
      } else {
        const cat = CATEGORY_QUERY_MAP[lower] ?? lower;
        tokens.push(`-category:${cat}`);
        summaryParts.push(`Excluding ${cat.charAt(0).toUpperCase() + cat.slice(1)}`);
      }
      return ' ';
    }
  );

  working = working.replace(
    /\b(?:without|no|excluding)\s+(?:any\s+)?attachments?\b/gi,
    () => {
      tokens.push('-has:attachment');
      summaryParts.push('No attachments');
      return ' ';
    }
  );

  const negFromRes = extractAddressClauses(
    working,
    /\b(?:not\s+from|excluding\s+from|except\s+from)\b/i,
    'from',
    ctx.contacts,
    false
  );
  working = negFromRes.working;
  for (const val of negFromRes.values) {
    tokens.push(/\s/.test(val) ? `-from:"${val}"` : `-from:${val}`);
    summaryParts.push(`Not from ${val}`);
  }

  // 2. Explicit user labels
  working = working.replace(
    /\b(?:labeled|tagged|under\s+label|with\s+label)\s+(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9/_-]+))/gi,
    (_m, q1: string, q2: string, bare: string) => {
      const rawLbl = q1 || q2 || bare;
      const matched = matchUserLabel(rawLbl, ctx.labels);
      const labelName = matched?.name ?? rawLbl;
      tokens.push(`label:${formatLabelOperatorValue(labelName)}`);
      summaryParts.push(`Label ${labelName}`);
      return ' ';
    }
  );

  // Match "in <known custom label>" (e.g. "in Work/Engineering" or "in Receipts")
  working = working.replace(
    /\bin\s+("[^"]+"|[A-Za-z0-9/_-]+)\b/gi,
    (full, candidate: string) => {
      const cleanCand = candidate.replace(/^"|"$/g, '');
      const lowerCand = cleanCand.toLowerCase();
      if (
        ['sent', 'trash', 'spam', 'draft', 'drafts', 'inbox', 'anywhere', 'all'].includes(
          lowerCand
        ) ||
        CATEGORY_QUERY_MAP[lowerCand] ||
        MONTH_NAMES.includes(lowerCand)
      ) {
        return full;
      }
      const matched = matchUserLabel(cleanCand, ctx.labels);
      if (!matched) return full;
      tokens.push(`label:${formatLabelOperatorValue(matched.name)}`);
      summaryParts.push(`Label ${matched.name}`);
      return ' ';
    }
  );

  // 3. Sender / recipient extraction
  const fromRes = extractAddressClauses(
    working,
    /\b(?:emails?\s+from|messages?\s+from|sent\s+by|emailed\s+by|from)\b/i,
    'from',
    ctx.contacts,
    true
  );
  working = fromRes.working;
  if (fromRes.values.length > 1) {
    const branch = fromRes.values
      .map((v) => (/\s/.test(v) ? `from:"${v}"` : `from:${v}`))
      .join(' OR ');
    tokens.push(`(${branch})`);
    summaryParts.push(`From ${fromRes.values.join(' or ')}`);
  } else if (fromRes.values.length === 1) {
    const v = fromRes.values[0];
    tokens.push(/\s/.test(v) ? `from:"${v}"` : `from:${v}`);
    summaryParts.push(`From ${v}`);
  }

  const toRes = extractAddressClauses(
    working,
    /\b(?:sent\s+to|emails?\s+to|messages?\s+to|to)\b/i,
    'to',
    ctx.contacts,
    false
  );
  working = toRes.working;
  for (const v of toRes.values) {
    tokens.push(/\s/.test(v) ? `to:"${v}"` : `to:${v}`);
    summaryParts.push(`To ${v}`);
  }

  // 4. Subject phrases
  working = working.replace(
    /\bsubject(?:\s+contains|\s+is|\s+about)?\s+"([^"]+)"/gi,
    (_m, phrase: string) => {
      tokens.push(`subject:"${phrase}"`);
      summaryParts.push(`Subject "${phrase}"`);
      return ' ';
    }
  );
  working = working.replace(
    /\bsubject(?:\s+contains|\s+is|\s+about)?\s+([A-Za-z0-9_-]+)/gi,
    (_m, word: string) => {
      tokens.push(`subject:${word}`);
      summaryParts.push(`Subject "${word}"`);
      return ' ';
    }
  );

  // 5. Relative & calendar dates (UTC aligned to parseDateSpecMs)
  working = working.replace(/\byesterday\b/gi, () => {
    const todayIso = toIsoDateUTC(now);
    const yesterdayIso = toIsoDateUTC(now - 86_400_000);
    tokens.push(`after:${yesterdayIso}`, `before:${todayIso}`);
    summaryParts.push('Yesterday');
    return ' ';
  });

  working = working.replace(/\btoday\b/gi, () => {
    tokens.push('newer_than:1d');
    summaryParts.push('Today');
    return ' ';
  });

  working = working.replace(
    /\b(?:in\s+the\s+)?(?:last|past)\s+(\d+)\s+(days?|weeks?|months?|years?)\b/gi,
    (_m, count: string, unit: string) => {
      const ch = durationUnitChar(unit);
      tokens.push(`newer_than:${count}${ch}`);
      summaryParts.push(`Last ${count} ${unit}`);
      return ' ';
    }
  );

  working = working.replace(
    /\b(?:older|more)\s+than\s+(\d+)\s+(days?|weeks?|months?|years?)(?:\s+ago)?\b/gi,
    (_m, count: string, unit: string) => {
      const ch = durationUnitChar(unit);
      tokens.push(`older_than:${count}${ch}`);
      summaryParts.push(`Older than ${count} ${unit}`);
      return ' ';
    }
  );

  working = working.replace(/\b(?:this|last|past)\s+week\b/gi, () => {
    tokens.push('newer_than:7d');
    summaryParts.push('Last 7 days');
    return ' ';
  });

  working = working.replace(/\b(?:last|past)\s+month\b/gi, () => {
    tokens.push('newer_than:30d');
    summaryParts.push('Last 30 days');
    return ' ';
  });

  working = working.replace(/\bthis\s+month\b/gi, () => {
    const d = new Date(now);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    tokens.push(`after:${y}-${m}-01`);
    summaryParts.push('This month');
    return ' ';
  });

  working = working.replace(/\b(?:last|past)\s+year\b/gi, () => {
    tokens.push('newer_than:1y');
    summaryParts.push('Last year');
    return ' ';
  });

  working = working.replace(/\bthis\s+year\b/gi, () => {
    const y = new Date(now).getUTCFullYear();
    tokens.push(`after:${y}-01-01`);
    summaryParts.push('This year');
    return ' ';
  });

  working = working.replace(
    /\bbefore\s+(\d{4}-\d{1,2}-\d{1,2}|\d{4})\b/gi,
    (_m, dateSpec: string) => {
      const normalized = /^\d{4}$/.test(dateSpec) ? `${dateSpec}-01-01` : dateSpec;
      tokens.push(`before:${normalized}`);
      summaryParts.push(`Before ${normalized}`);
      return ' ';
    }
  );

  working = working.replace(
    /\b(?:after|since)\s+(\d{4}-\d{1,2}-\d{1,2}|\d{4})\b/gi,
    (_m, dateSpec: string) => {
      const normalized = /^\d{4}$/.test(dateSpec) ? `${dateSpec}-01-01` : dateSpec;
      tokens.push(`after:${normalized}`);
      summaryParts.push(`After ${normalized}`);
      return ' ';
    }
  );

  working = working.replace(
    /\b(?:in|during)\s+(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+(\d{4}))?\b/gi,
    (_m, monthWord: string, yearStr?: string) => {
      const monthIdx = MONTH_NAMES.indexOf(monthWord.toLowerCase());
      if (monthIdx === -1) return ' ';
      const nowDate = new Date(now);
      let year = yearStr ? Number(yearStr) : nowDate.getUTCFullYear();
      if (!yearStr && monthIdx > nowDate.getUTCMonth()) {
        year -= 1;
      }
      const startIso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-01`;
      const nextYear = monthIdx === 11 ? year + 1 : year;
      const nextMonth = monthIdx === 11 ? 1 : monthIdx + 2;
      const endIso = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
      tokens.push(`after:${startIso}`, `before:${endIso}`);
      summaryParts.push(`${monthWord.charAt(0).toUpperCase() + monthWord.slice(1)} ${year}`);
      return ' ';
    }
  );

  // 6. Message size
  working = working.replace(
    /\b(?:(?:larger|bigger|greater)\s+than|over)\s+(\d+(?:\.\d+)?)\s*(b|kb|k|mb|m|gb|g)\b/gi,
    (_m, num: string, unit: string) => {
      const normUnit = unit.toUpperCase();
      tokens.push(`larger:${num}${normUnit}`);
      summaryParts.push(`Larger than ${num}${normUnit}`);
      return ' ';
    }
  );

  working = working.replace(
    /\b(?:smaller\s+than|under)\s+(\d+(?:\.\d+)?)\s*(b|kb|k|mb|m|gb|g)\b/gi,
    (_m, num: string, unit: string) => {
      const normUnit = unit.toUpperCase();
      tokens.push(`smaller:${num}${normUnit}`);
      summaryParts.push(`Smaller than ${num}${normUnit}`);
      return ' ';
    }
  );

  // 7. Flags, Mailboxes & Categories
  working = working.replace(/\bunread\b/gi, () => {
    tokens.push('is:unread');
    summaryParts.push('Unread');
    return ' ';
  });

  working = working.replace(/\b(?:already\s+read|only\s+read)\b/gi, () => {
    tokens.push('is:read');
    summaryParts.push('Read');
    return ' ';
  });

  working = working.replace(/\b(?:starred|flagged)\b/gi, () => {
    tokens.push('is:starred');
    summaryParts.push('Starred');
    return ' ';
  });

  working = working.replace(/\bimportant\b/gi, () => {
    tokens.push('is:important');
    summaryParts.push('Important');
    return ' ';
  });

  working = working.replace(/\bmuted\b/gi, () => {
    tokens.push('is:muted');
    summaryParts.push('Muted');
    return ' ';
  });

  working = working.replace(
    /\b(?:anywhere|including\s+(?:spam|trash)(?:\s+and\s+(?:spam|trash))?)\b/gi,
    () => {
      tokens.push('in:anywhere');
      summaryParts.push('All mail + Spam/Trash');
      return ' ';
    }
  );

  working = working.replace(/\b(?:in\s+)?sent(?:\s+mail)?\b/gi, () => {
    tokens.push('in:sent');
    summaryParts.push('In Sent');
    return ' ';
  });

  working = working.replace(/\b(?:in\s+)?drafts?\b/gi, () => {
    tokens.push('in:drafts');
    summaryParts.push('In Drafts');
    return ' ';
  });

  working = working.replace(/\b(?:in\s+)?(?:trash|deleted)\b/gi, () => {
    tokens.push('in:trash');
    summaryParts.push('In Trash');
    return ' ';
  });

  working = working.replace(/\b(?:in\s+)?(?:spam|junk)\b/gi, () => {
    tokens.push('in:spam');
    summaryParts.push('In Spam');
    return ' ';
  });

  working = working.replace(
    /\b(?:in\s+)?(primary|social|updates|forums|promotions|promos)\b/gi,
    (_m, catWord: string) => {
      const cat = CATEGORY_QUERY_MAP[catWord.toLowerCase()] ?? 'primary';
      tokens.push(`category:${cat}`);
      summaryParts.push(`Category ${cat}`);
      return ' ';
    }
  );

  // 8. Attachments & Content Cues
  working = working.replace(/\bpdfs?\b/gi, () => {
    tokens.push('has:attachment', 'filename:pdf');
    summaryParts.push('PDF attachment');
    return ' ';
  });

  working = working.replace(/\b(?:spreadsheets?|excel|xlsx|csv)\b/gi, () => {
    tokens.push('has:attachment', '(filename:xlsx OR filename:csv)');
    summaryParts.push('Spreadsheet attachment');
    return ' ';
  });

  working = working.replace(/\b(?:word\s+docs?|docx?)\b/gi, () => {
    tokens.push('has:attachment', 'filename:doc');
    summaryParts.push('Document attachment');
    return ' ';
  });

  working = working.replace(/\b(?:images?|photos?|pictures?|png|jpe?g)\b/gi, () => {
    tokens.push('has:attachment', '(filename:png OR filename:jpg)');
    summaryParts.push('Image attachment');
    return ' ';
  });

  working = working.replace(
    /\b(?:with\s+)?(?:an?\s+)?attachments?\b|\battached\b|\bwith\s+files?\b/gi,
    () => {
      tokens.push('has:attachment');
      summaryParts.push('Has attachment');
      return ' ';
    }
  );

  working = working.replace(/\b(?:with|has)\s+links?\b/gi, () => {
    tokens.push('has:link');
    summaryParts.push('Has link');
    return ' ';
  });

  working = working.replace(/\bmagic\s+cues?\b|\bhas\s+cues?\b/gi, () => {
    tokens.push('has:cue');
    summaryParts.push('Has Magic Cue');
    return ' ';
  });

  // 9. Remaining topic keywords & quoted phrases
  working = working.replace(/"([^"]+)"/g, (_m, phrase: string) => {
    const clean = phrase.trim();
    if (clean) {
      tokens.push(`"${clean}"`);
      summaryParts.push(`"${clean}"`);
    }
    return ' ';
  });

  const remainingWords = working
    .replace(/[,;!?]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !TOPIC_STOP_WORDS.has(w.toLowerCase()));

  if (remainingWords.length > 0) {
    tokens.push(...remainingWords);
    summaryParts.push(`"${remainingWords.join(' ')}"`);
  }

  const dedupedTokens = Array.from(new Set(tokens));
  const gmailQuery =
    dedupedTokens.length > 0 ? dedupedTokens.join(' ') : originalText;
  const explanation =
    summaryParts.length > 0
      ? Array.from(new Set(summaryParts)).join(' · ')
      : originalText;

  return {
    originalText,
    gmailQuery,
    explanation,
    provider: 'heuristic',
    usedAI: false,
  };
}

export function parseNaturalLanguageFilterLocally(
  rawText: string,
  ctx: NaturalLanguageContext
): NaturalLanguageFilterResult {
  const originalText = rawText.trim();
  const action: FilterAction = {};
  const criteria: FilterCriteria = {};
  const actionSummaries: string[] = [];
  let suggestedNewLabelName: string | undefined;

  if (!originalText) {
    return {
      originalText,
      name: '',
      criteria: {},
      action: {},
      explanation: '',
      provider: 'heuristic',
    };
  }

  let working = ` ${originalText} `;

  // 1. Extract label & category actions while preserving criteria spans
  const labelWithTargetMatch = working.match(
    /\b(?:apply\s+(?:the\s+)?label|label|tag)(?:\s+(?:anything|all|messages?|emails?|them|it))?(?:\s+([^,;]+?))?\s+as\s+("([^"]+)"|'([^']+)'|([A-Za-z0-9/_-]+))/i
  );

  if (labelWithTargetMatch) {
    const middleCriteria = labelWithTargetMatch[1] ?? '';
    const rawLabel =
      labelWithTargetMatch[3] ||
      labelWithTargetMatch[4] ||
      labelWithTargetMatch[5] ||
      '';
    const matched = matchUserLabel(rawLabel, ctx.labels);
    if (matched) {
      action.addLabelIds = [matched.id];
      actionSummaries.push(`Label "${matched.name}"`);
    } else if (rawLabel.trim()) {
      suggestedNewLabelName = rawLabel.trim();
      actionSummaries.push(`Label "${suggestedNewLabelName}"`);
    }
    const idx = labelWithTargetMatch.index ?? 0;
    working = `${working.slice(0, idx)} , ${middleCriteria} , ${working.slice(idx + labelWithTargetMatch[0].length)}`;
  }

  working = working.replace(
    /\b(?:apply(?:\s+the)?\s+label|file(?:\s+it|\s+them)?\s+under|label(?:\s+it|\s+them)?\s+as|tag(?:\s+it|\s+them)?\s+as)\s+("([^"]+)"|'([^']+)'|([A-Za-z0-9/_-]+(?:\s+[A-Za-z0-9/_-]+)?))/gi,
    (_m, _full: string, q1: string, q2: string, bare: string) => {
      const rawLabel = (q1 || q2 || bare || '')
        .split(/\s+(?:and|when|if|or)\b/i)[0]
        .trim();
      if (rawLabel) {
        const matched = matchUserLabel(rawLabel, ctx.labels);
        if (matched) {
          action.addLabelIds = Array.from(
            new Set([...(action.addLabelIds ?? []), matched.id])
          );
          actionSummaries.push(`Label "${matched.name}"`);
        } else {
          suggestedNewLabelName = rawLabel;
          actionSummaries.push(`Label "${rawLabel}"`);
        }
      }
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:categorize|move|put|classify)(?:\s+it|\s+them)?\s+(?:as|to|into)\s+(primary|social|updates|forums|promotions|promos)\b/gi,
    (_m, catWord: string) => {
      const catId = CATEGORY_MAP[catWord.toLowerCase()];
      if (catId) {
        action.category = catId as FilterAction['category'];
        actionSummaries.push(`Category ${catWord}`);
      }
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:skip(?:\s+the)?\s+inbox|auto[- ]?archive|archive(?:\s+it|\s+them)?)\b/gi,
    () => {
      action.skipInbox = true;
      actionSummaries.push('Skip Inbox');
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:mark(?:\s+it|\s+them)?\s+(?:as\s+)?read)\b/gi,
    () => {
      action.markAsRead = true;
      actionSummaries.push('Mark read');
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:always\s+)?mark(?:\s+it|\s+them)?\s+(?:as\s+)?important\b/gi,
    () => {
      action.markImportant = true;
      actionSummaries.push('Mark important');
      return ' , ';
    }
  );

  working = working.replace(/\b(?:star(?:\s+it|\s+them)?|add\s+a?\s*star)\b/gi, () => {
    action.star = true;
    actionSummaries.push('Star');
    return ' , ';
  });

  working = working.replace(
    /\b(?:never\s+(?:send(?:\s+it|\s+them)?\s+to\s+)?spam|not\s+spam)\b/gi,
    () => {
      action.neverSpam = true;
      actionSummaries.push('Never Spam');
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:delete(?:\s+it|\s+them)?|(?:move|send)(?:\s+it|\s+them)?\s+to\s+trash|trash(?:\s+it|\s+them)?)\b/gi,
    () => {
      action.deleteIt = true;
      actionSummaries.push('Delete');
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:always\s+notify(?:\s+me)?|always\s+alert(?:\s+me)?)\b/gi,
    () => {
      action.notifyOverride = 'always';
      actionSummaries.push('Always Notify');
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:never\s+notify(?:\s+me)?|do\s+not\s+notify|don't\s+notify|silence(?:\s+notifications?)?|mute\s+notifications?)\b/gi,
    () => {
      action.notifyOverride = 'never';
      actionSummaries.push('Never Notify');
      return ' , ';
    }
  );

  // 2. Extract criteria from the remaining text
  const fromRes = extractAddressClauses(
    working,
    /\b(?:emails?\s+from|messages?\s+from|anything\s+from|from)\b/i,
    'from',
    ctx.contacts,
    true
  );
  working = fromRes.working;
  if (fromRes.values.length > 0) {
    criteria.from = fromRes.values.join(' OR ');
  }

  const toRes = extractAddressClauses(
    working,
    /\b(?:sent\s+to|emails?\s+to|to)\b/i,
    'to',
    ctx.contacts,
    false
  );
  working = toRes.working;
  if (toRes.values.length > 0) {
    criteria.to = toRes.values.join(' OR ');
  }

  working = working.replace(
    /\bsubject(?:\s+contains|\s+is|\s+about)?\s+"([^"]+)"/gi,
    (_m, phrase: string) => {
      criteria.subject = phrase.trim();
      return ' , ';
    }
  );
  working = working.replace(
    /\bsubject(?:\s+contains|\s+is|\s+about)?\s+([A-Za-z0-9_-]+)/gi,
    (_m, word: string) => {
      criteria.subject = word.trim();
      return ' , ';
    }
  );

  const queryExtras: string[] = [];
  working = working.replace(/\bpdfs?\b/gi, () => {
    criteria.hasAttachment = true;
    queryExtras.push('filename:pdf');
    return ' , ';
  });

  working = working.replace(
    /\b(?:with|has)\s+(?:an?\s+)?attachments?\b/gi,
    () => {
      criteria.hasAttachment = true;
      return ' , ';
    }
  );

  working = working.replace(
    /\b(?:without|not\s+containing|doesn'?t\s+have)\s+("([^"]+)"|([A-Za-z0-9_-]+))/gi,
    (_m, _all: string, q: string, bare: string) => {
      const val = (q || bare || '').trim();
      if (val) {
        criteria.negatedQuery = criteria.negatedQuery
          ? `${criteria.negatedQuery} ${val}`
          : val;
      }
      return ' , ';
    }
  );

  const remWords = working
    .replace(/[,;!?]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !TOPIC_STOP_WORDS.has(w.toLowerCase()));

  const queryParts = [...queryExtras, ...remWords];
  if (queryParts.length > 0) {
    criteria.query = queryParts.join(' ');
  }

  const criteriaSummary: string[] = [];
  if (criteria.from) criteriaSummary.push(`from ${criteria.from}`);
  if (criteria.to) criteriaSummary.push(`to ${criteria.to}`);
  if (criteria.subject) criteriaSummary.push(`subject "${criteria.subject}"`);
  if (criteria.hasAttachment) criteriaSummary.push('has attachment');
  if (criteria.query) criteriaSummary.push(`"${criteria.query}"`);
  if (criteria.negatedQuery) criteriaSummary.push(`not "${criteria.negatedQuery}"`);

  const name =
    criteriaSummary.length > 0
      ? criteriaSummary.slice(0, 2).join(', ').replace(/^./, (c) => c.toUpperCase())
      : originalText.slice(0, 48);

  const explanationParts = [
    criteriaSummary.length > 0 ? `Match: ${criteriaSummary.join(' · ')}` : '',
    actionSummaries.length > 0 ? `Do: ${actionSummaries.join(' · ')}` : '',
  ].filter(Boolean);

  return {
    originalText,
    name,
    criteria,
    action,
    explanation: explanationParts.join(' → ') || originalText,
    provider: 'heuristic',
    ...(suggestedNewLabelName ? { suggestedNewLabelName } : {}),
  };
}

function collectAtomsWithOr(
  clause: QueryClause,
  out: Array<{ atom: QueryAtom; inOr: boolean }> = [],
  inOr = false
): Array<{ atom: QueryAtom; inOr: boolean }> {
  if (clause.type === 'atom') {
    out.push({ atom: clause.atom, inOr });
  } else if (clause.type === 'and') {
    for (const c of clause.clauses) collectAtomsWithOr(c, out, inOr);
  } else {
    for (const b of clause.branches) collectAtomsWithOr(b, out, true);
  }
  return out;
}

export function gmailQueryToFilterCriteria(rawQuery: string): FilterCriteria {
  const trimmed = rawQuery.trim();
  if (!trimmed) return {};

  const parsed = parseGmailQuery(trimmed);
  const atoms = collectAtomsWithOr(parsed.root);
  const criteria: FilterCriteria = {};
  const fromVals: string[] = [];
  const toVals: string[] = [];
  const subjectVals: string[] = [];
  const negTerms: string[] = [];
  const queryTerms: string[] = [];

  for (const { atom } of atoms) {
    if (atom.negated) {
      if (atom.kind === 'operator' && atom.operator) {
        negTerms.push(
          atom.exactPhrase
            ? `${atom.operator}:"${atom.value}"`
            : `${atom.operator}:${atom.value}`
        );
      } else {
        negTerms.push(atom.exactPhrase ? `"${atom.value}"` : atom.value);
      }
      continue;
    }

    if (atom.kind === 'operator') {
      switch (atom.operator) {
        case 'from':
          fromVals.push(atom.value);
          break;
        case 'to':
          toVals.push(atom.value);
          break;
        case 'subject':
          subjectVals.push(atom.value);
          break;
        case 'has':
          if (
            atom.value.toLowerCase() === 'attachment' ||
            atom.value.toLowerCase() === 'attachments'
          ) {
            criteria.hasAttachment = true;
          } else {
            queryTerms.push(`has:${atom.value}`);
          }
          break;
        default:
          queryTerms.push(
            atom.exactPhrase
              ? `${atom.operator}:"${atom.value}"`
              : `${atom.operator}:${atom.value}`
          );
          break;
      }
    } else {
      queryTerms.push(atom.exactPhrase ? `"${atom.value}"` : atom.value);
    }
  }

  if (fromVals.length > 0) criteria.from = fromVals.join(' OR ');
  if (toVals.length > 0) criteria.to = toVals.join(' OR ');
  if (subjectVals.length > 0) criteria.subject = subjectVals.join(' OR ');
  if (negTerms.length > 0) criteria.negatedQuery = negTerms.join(' ');
  if (queryTerms.length > 0) criteria.query = queryTerms.join(' ');

  return criteria;
}

export function buildNLSearchPrompts(
  rawText: string,
  ctx: NaturalLanguageContext
): { system: string; prompt: string } {
  const todayIso = toIsoDateUTC(ctx.now ?? Date.now());
  const labelNames = ctx.labels
    .filter((l) => l.type === 'user')
    .slice(0, 20)
    .map((l) => l.name);
  const contactLines = ctx.contacts
    .slice(0, 12)
    .map((c) => `${c.name} <${c.email}>`);

  const system = [
    `Convert a user's natural-language email search into CleanMail Gmail search syntax. Today is ${todayIso}.`,
    'Supported operators: from:, to:, cc:, subject:, label:, category:(primary|social|updates|forums|promotions), is:(unread|read|starred|important|muted), in:(inbox|sent|drafts|trash|spam|anywhere), has:(attachment|link|cue), filename:, newer_than:(Nd|Nw|Nm|Ny), older_than:(Nd|Nw|Nm|Ny), before:YYYY-MM-DD, after:YYYY-MM-DD, larger:, smaller:, OR, -negation, "exact phrase".',
    'Reply ONLY with valid JSON: {"gmailQuery":"...","explanation":"concise summary"}.',
    'Examples:',
    '- "unread pdfs from sam last week not promos" -> {"gmailQuery":"from:sam.rivera@gmail.com is:unread has:attachment filename:pdf newer_than:7d -category:promotions","explanation":"From Sam · Unread · PDF · Last 7 days · No Promotions"}',
    '- "starred receipts from amazon over 1mb" -> {"gmailQuery":"from:amazon is:starred receipt larger:1MB","explanation":"From Amazon · Starred · receipts · >1MB"}',
  ].join('\n');

  const contextLines: string[] = [`Query: ${rawText.trim()}`];
  if (contactLines.length > 0) {
    contextLines.push(`Known contacts: ${contactLines.join('; ')}`);
  }
  if (labelNames.length > 0) {
    contextLines.push(`User labels: ${labelNames.join(', ')}`);
  }

  return { system, prompt: contextLines.join('\n') };
}

export function buildNLFilterPrompts(
  rawText: string,
  ctx: NaturalLanguageContext
): { system: string; prompt: string } {
  const labelNames = ctx.labels
    .filter((l) => l.type === 'user')
    .slice(0, 20)
    .map((l) => l.name);
  const contactLines = ctx.contacts
    .slice(0, 12)
    .map((c) => `${c.name} <${c.email}>`);

  const system = [
    'Convert a user description into a Gmail filter rule.',
    'Reply ONLY with valid JSON matching:',
    '{"name":"short title","criteria":{"from":"...","to":"...","subject":"...","query":"...","negatedQuery":"...","hasAttachment":false},"action":{"skipInbox":false,"markAsRead":false,"star":false,"markImportant":false,"neverSpam":false,"deleteIt":false,"labelName":"...","category":"CATEGORY_UPDATES","notifyOverride":"default"},"explanation":"Match ... -> Do ..."}',
    'Only include non-empty fields in criteria and true/non-empty fields in action.',
    'Example: "Skip inbox, mark read, and label @substack.com as Reading" -> {"name":"Substack Reading","criteria":{"from":"@substack.com"},"action":{"skipInbox":true,"markAsRead":true,"labelName":"Reading"},"explanation":"Match from @substack.com -> Skip Inbox, Mark read, Label Reading"}',
  ].join('\n');

  const contextLines: string[] = [`Rule: ${rawText.trim()}`];
  if (contactLines.length > 0) {
    contextLines.push(`Known contacts: ${contactLines.join('; ')}`);
  }
  if (labelNames.length > 0) {
    contextLines.push(`Existing labels: ${labelNames.join(', ')}`);
  }

  return { system, prompt: contextLines.join('\n') };
}
