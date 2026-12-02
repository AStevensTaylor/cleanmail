import {
  EmailMessage,
  EmailThread,
  GmailLabel,
  SearchFilterChips,
} from '@/types/mail';

export type SearchOperator =
  | 'from'
  | 'to'
  | 'cc'
  | 'bcc'
  | 'subject'
  | 'label'
  | 'in'
  | 'category'
  | 'is'
  | 'has'
  | 'filename'
  | 'older_than'
  | 'newer_than'
  | 'before'
  | 'after'
  | 'larger'
  | 'smaller';

export interface QueryAtom {
  kind: 'operator' | 'text';
  operator?: SearchOperator;
  value: string;
  negated: boolean;
  exactPhrase?: boolean;
}

export type QueryClause =
  | { type: 'atom'; atom: QueryAtom }
  | { type: 'or'; branches: QueryClause[] }
  | { type: 'and'; clauses: QueryClause[] };

export interface ParsedGmailQuery {
  raw: string;
  root: QueryClause;
  includeTrashAndSpam: boolean;
  includeTrashOnly: boolean;
  includeSpamOnly: boolean;
}

const KNOWN_OPERATORS = new Set<string>([
  'from',
  'to',
  'cc',
  'bcc',
  'subject',
  'label',
  'in',
  'category',
  'is',
  'has',
  'filename',
  'older_than',
  'newer_than',
  'before',
  'after',
  'larger',
  'smaller',
]);

interface Token {
  type: 'TERM' | 'OR' | 'LBRACE' | 'RBRACE' | 'LPAREN' | 'RPAREN';
  value: string;
  negated?: boolean;
  exactPhrase?: boolean;
}

function tokenizeQuery(raw: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = raw.length;

  while (i < n) {
    while (i < n && /\s/.test(raw[i])) i++;
    if (i >= n) break;

    const ch = raw[i];
    if (ch === '{') {
      tokens.push({ type: 'LBRACE', value: '{' });
      i++;
      continue;
    }
    if (ch === '}') {
      tokens.push({ type: 'RBRACE', value: '}' });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i++;
      continue;
    }

    let negated = false;
    if (ch === '-' && i + 1 < n && !/\s/.test(raw[i + 1])) {
      negated = true;
      i++;
    }

    if (raw[i] === '"') {
      i++;
      let buf = '';
      while (i < n && raw[i] !== '"') {
        buf += raw[i];
        i++;
      }
      if (i < n && raw[i] === '"') i++;
      tokens.push({
        type: 'TERM',
        value: buf,
        negated,
        exactPhrase: true,
      });
      continue;
    }

    let buf = '';
    let exactPhrase = false;
    while (i < n && !/[\s{}()]/.test(raw[i])) {
      if (raw[i] === '"') {
        exactPhrase = true;
        i++;
        while (i < n && raw[i] !== '"') {
          buf += raw[i];
          i++;
        }
        if (i < n && raw[i] === '"') i++;
      } else {
        buf += raw[i];
        i++;
      }
    }

    if (!negated && !exactPhrase && buf === 'OR') {
      tokens.push({ type: 'OR', value: 'OR' });
    } else if (buf.length > 0) {
      tokens.push({
        type: 'TERM',
        value: buf,
        negated,
        exactPhrase,
      });
    }
  }

  return tokens;
}

function tokenToAtom(token: Token): QueryAtom {
  const negated = Boolean(token.negated);
  const rawVal = token.value;
  const colonIdx = rawVal.indexOf(':');
  if (colonIdx > 0) {
    const opCandidate = rawVal.slice(0, colonIdx).toLowerCase();
    const rest = rawVal.slice(colonIdx + 1);
    if (KNOWN_OPERATORS.has(opCandidate) && rest.length > 0) {
      return {
        kind: 'operator',
        operator: opCandidate as SearchOperator,
        value: rest,
        negated,
        exactPhrase: token.exactPhrase,
      };
    }
  }
  return {
    kind: 'text',
    value: rawVal,
    negated,
    exactPhrase: token.exactPhrase,
  };
}

function parseTokens(tokens: Token[]): QueryClause {
  let pos = 0;

  function parsePrimary(): QueryClause | null {
    if (pos >= tokens.length) return null;
    const tok = tokens[pos];

    if (tok.type === 'LBRACE') {
      pos++;
      const items: QueryClause[] = [];
      while (pos < tokens.length && tokens[pos].type !== 'RBRACE') {
        if (tokens[pos].type === 'OR') {
          pos++;
          continue;
        }
        const item = parsePrimary();
        if (item) items.push(item);
        else pos++;
      }
      if (pos < tokens.length && tokens[pos].type === 'RBRACE') pos++;
      if (items.length === 0) return { type: 'and', clauses: [] };
      if (items.length === 1) return items[0];
      return { type: 'or', branches: items };
    }

    if (tok.type === 'LPAREN') {
      pos++;
      const inner = parseOrExpr('RPAREN');
      if (pos < tokens.length && tokens[pos].type === 'RPAREN') pos++;
      return inner;
    }

    if (tok.type === 'TERM') {
      pos++;
      return { type: 'atom', atom: tokenToAtom(tok) };
    }

    return null;
  }

  function parseAndSeq(stopAt?: Token['type']): QueryClause {
    const clauses: QueryClause[] = [];
    while (pos < tokens.length) {
      const tok = tokens[pos];
      if (tok.type === 'OR') break;
      if (stopAt && tok.type === stopAt) break;
      if (tok.type === 'RBRACE' || tok.type === 'RPAREN') break;
      const item = parsePrimary();
      if (item) clauses.push(item);
      else pos++;
    }
    if (clauses.length === 1) return clauses[0];
    return { type: 'and', clauses };
  }

  function parseOrExpr(stopAt?: Token['type']): QueryClause {
    const first = parseAndSeq(stopAt);
    const branches: QueryClause[] = [first];
    while (pos < tokens.length && tokens[pos].type === 'OR') {
      pos++;
      const next = parseAndSeq(stopAt);
      branches.push(next);
    }
    if (branches.length === 1) return branches[0];
    return { type: 'or', branches };
  }

  return parseOrExpr();
}

function collectAtoms(clause: QueryClause, out: QueryAtom[] = []): QueryAtom[] {
  if (clause.type === 'atom') {
    out.push(clause.atom);
  } else if (clause.type === 'and') {
    for (const c of clause.clauses) collectAtoms(c, out);
  } else {
    for (const b of clause.branches) collectAtoms(b, out);
  }
  return out;
}

export function parseGmailQuery(raw: string): ParsedGmailQuery {
  const trimmed = raw.trim();
  const tokens = tokenizeQuery(trimmed);
  const root = parseTokens(tokens);
  const atoms = collectAtoms(root);

  let includeTrashAndSpam = false;
  let includeTrashOnly = false;
  let includeSpamOnly = false;

  for (const atom of atoms) {
    if (atom.kind === 'operator' && !atom.negated) {
      const val = atom.value.toLowerCase();
      if (atom.operator === 'in' && (val === 'anywhere' || val === 'all')) {
        includeTrashAndSpam = true;
      }
      if ((atom.operator === 'in' || atom.operator === 'label') && val === 'trash') {
        includeTrashOnly = true;
      }
      if ((atom.operator === 'in' || atom.operator === 'label') && val === 'spam') {
        includeSpamOnly = true;
      }
    }
  }

  return {
    raw: trimmed,
    root,
    includeTrashAndSpam,
    includeTrashOnly,
    includeSpamOnly,
  };
}

export function parseRelativeDurationMs(spec: string): number | null {
  const m = spec.trim().toLowerCase().match(/^(\d+)([dwmy])$/);
  if (!m) return null;
  const count = Number(m[1]);
  const unit = m[2];
  const dayMs = 86_400_000;
  switch (unit) {
    case 'd':
      return count * dayMs;
    case 'w':
      return count * 7 * dayMs;
    case 'm':
      return count * 30 * dayMs;
    case 'y':
      return count * 365 * dayMs;
    default:
      return null;
  }
}

export function parseDateSpecMs(spec: string): number | null {
  const cleaned = spec.trim().replace(/\//g, '-');
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) {
    const parsed = Date.parse(cleaned);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  return Date.UTC(year, month, day);
}

export function parseSizeBytes(spec: string): number | null {
  const m = spec.trim().toUpperCase().match(/^(\d+(?:\.\d+)?)\s*(B|K|KB|M|MB|G|GB)?$/);
  if (!m) return null;
  const num = Number(m[1]);
  const unit = m[2] || 'B';
  switch (unit) {
    case 'B':
      return num;
    case 'K':
    case 'KB':
      return num * 1024;
    case 'M':
    case 'MB':
      return num * 1024 * 1024;
    case 'G':
    case 'GB':
      return num * 1024 * 1024 * 1024;
    default:
      return null;
  }
}

function normalizeLabelSlug(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/\//g, '-');
}

function threadHasLabel(
  thread: EmailThread,
  messages: EmailMessage[],
  target: string,
  labels: GmailLabel[]
): boolean {
  const needle = target.trim().toLowerCase();
  const needleSlug = normalizeLabelSlug(target);
  const allLabelIds = new Set<string>(thread.labelIds);
  for (const m of messages) {
    for (const id of m.labelIds) allLabelIds.add(id);
  }

  for (const id of allLabelIds) {
    if (id.toLowerCase() === needle || normalizeLabelSlug(id) === needleSlug) {
      return true;
    }
    const labelObj = labels.find((l) => l.id === id);
    if (labelObj) {
      const nameLower = labelObj.name.toLowerCase();
      const slug = normalizeLabelSlug(labelObj.name);
      if (
        nameLower === needle ||
        slug === needleSlug ||
        nameLower.endsWith(`/${needle}`)
      ) {
        return true;
      }
    }
  }
  return false;
}

function matchAddressList(
  list: Array<{ name: string; email: string }>,
  needle: string
): boolean {
  const q = needle.toLowerCase();
  return list.some(
    (addr) =>
      addr.email.toLowerCase().includes(q) || addr.name.toLowerCase().includes(q)
  );
}

function matchAtom(
  atom: QueryAtom,
  thread: EmailThread,
  messages: EmailMessage[],
  labels: GmailLabel[],
  now: number
): boolean {
  const val = atom.value.trim();
  const lower = val.toLowerCase();
  let matched = false;

  if (atom.kind === 'text') {
    const haystackParts: string[] = [
      thread.subject,
      thread.snippet,
      ...thread.participants.map((p) => `${p.name} ${p.email}`),
      ...thread.magicCues.map(
        (c) =>
          `${c.title} ${c.subtitle} ${c.confirmationCode ?? ''} ${c.location ?? ''} ${c.keywords.join(' ')}`
      ),
    ];
    for (const m of messages) {
      haystackParts.push(
        m.subject,
        m.bodyText,
        m.from.name,
        m.from.email,
        ...m.to.map((a) => `${a.name} ${a.email}`),
        ...m.attachments.map((a) => a.filename)
      );
    }
    const haystack = haystackParts.join('\n').toLowerCase();
    matched = haystack.includes(lower);
  } else {
    switch (atom.operator) {
      case 'from':
        matched =
          messages.some((m) => matchAddressList([m.from], val)) ||
          matchAddressList(thread.participants, val);
        break;

      case 'to':
        matched = messages.some((m) => matchAddressList(m.to, val));
        break;

      case 'cc':
        matched = messages.some((m) => matchAddressList(m.cc, val));
        break;

      case 'bcc':
        matched = messages.some((m) => matchAddressList(m.bcc, val));
        break;

      case 'subject':
        matched =
          thread.subject.toLowerCase().includes(lower) ||
          messages.some((m) => m.subject.toLowerCase().includes(lower));
        break;

      case 'label':
        matched = threadHasLabel(thread, messages, val, labels);
        break;

      case 'category': {
        const catMap: Record<string, string> = {
          primary: 'CATEGORY_PERSONAL',
          personal: 'CATEGORY_PERSONAL',
          social: 'CATEGORY_SOCIAL',
          updates: 'CATEGORY_UPDATES',
          forums: 'CATEGORY_FORUMS',
          promotions: 'CATEGORY_PROMOTIONS',
        };
        const targetId = catMap[lower] || `CATEGORY_${lower.toUpperCase()}`;
        matched =
          thread.labelIds.includes(targetId) ||
          (lower === 'primary' &&
            thread.labelIds.includes('INBOX') &&
            !thread.labelIds.some((id) =>
              [
                'CATEGORY_SOCIAL',
                'CATEGORY_UPDATES',
                'CATEGORY_FORUMS',
                'CATEGORY_PROMOTIONS',
              ].includes(id)
            ));
        break;
      }

      case 'in': {
        switch (lower) {
          case 'anywhere':
          case 'all':
            matched = true;
            break;
          case 'inbox':
            matched = thread.labelIds.includes('INBOX');
            break;
          case 'trash':
            matched = thread.labelIds.includes('TRASH');
            break;
          case 'spam':
            matched = thread.labelIds.includes('SPAM');
            break;
          case 'sent':
            matched =
              thread.labelIds.includes('SENT') || messages.some((m) => m.isSent);
            break;
          case 'draft':
          case 'drafts':
            matched =
              thread.labelIds.includes('DRAFT') ||
              messages.some((m) => m.isDraft);
            break;
          case 'starred':
            matched = thread.isStarred || thread.labelIds.includes('STARRED');
            break;
          case 'snoozed':
            matched =
              thread.labelIds.includes('SNOOZED') ||
              Boolean(thread.snoozedUntil && thread.snoozedUntil > now);
            break;
          case 'scheduled':
            matched =
              thread.labelIds.includes('SCHEDULED') ||
              messages.some((m) => Boolean(m.scheduledAt));
            break;
          case 'important':
            matched =
              thread.isImportant || thread.labelIds.includes('IMPORTANT');
            break;
          case 'outbox':
            matched = thread.labelIds.includes('OUTBOX');
            break;
          default:
            matched = threadHasLabel(thread, messages, val, labels);
            break;
        }
        break;
      }

      case 'is': {
        switch (lower) {
          case 'unread':
            matched = thread.isUnread;
            break;
          case 'read':
            matched = !thread.isUnread;
            break;
          case 'starred':
            matched = thread.isStarred || thread.labelIds.includes('STARRED');
            break;
          case 'important':
            matched =
              thread.isImportant || thread.labelIds.includes('IMPORTANT');
            break;
          case 'snoozed':
            matched =
              thread.labelIds.includes('SNOOZED') ||
              Boolean(thread.snoozedUntil && thread.snoozedUntil > now);
            break;
          case 'muted':
            matched = thread.isMuted;
            break;
          case 'sent':
            matched =
              thread.labelIds.includes('SENT') || messages.some((m) => m.isSent);
            break;
          case 'draft':
            matched =
              thread.labelIds.includes('DRAFT') ||
              messages.some((m) => m.isDraft);
            break;
          case 'scheduled':
            matched =
              thread.labelIds.includes('SCHEDULED') ||
              messages.some((m) => Boolean(m.scheduledAt));
            break;
          default:
            matched = false;
        }
        break;
      }

      case 'has': {
        switch (lower) {
          case 'attachment':
          case 'attachments':
            matched =
              thread.hasAttachments ||
              messages.some((m) => m.attachments.length > 0);
            break;
          case 'link':
          case 'links':
            matched = messages.some((m) => /https?:\/\/\S+/i.test(m.bodyText));
            break;
          case 'userlabels':
            matched = thread.labelIds.some((id) => {
              const lbl = labels.find((l) => l.id === id);
              return lbl?.type === 'user';
            });
            break;
          case 'nouserlabels':
            matched = !thread.labelIds.some((id) => {
              const lbl = labels.find((l) => l.id === id);
              return lbl?.type === 'user';
            });
            break;
          case 'cue':
          case 'magiccue':
            matched = thread.magicCues.length > 0;
            break;
          default:
            matched = false;
        }
        break;
      }

      case 'filename':
        matched = messages.some((m) =>
          m.attachments.some(
            (att) =>
              att.filename.toLowerCase().includes(lower) ||
              att.mimeType.toLowerCase().includes(lower)
          )
        );
        break;

      case 'older_than': {
        const dur = parseRelativeDurationMs(val);
        matched = dur !== null ? thread.lastMessageDate < now - dur : false;
        break;
      }

      case 'newer_than': {
        const dur = parseRelativeDurationMs(val);
        matched = dur !== null ? thread.lastMessageDate >= now - dur : false;
        break;
      }

      case 'before': {
        const ts = parseDateSpecMs(val);
        matched = ts !== null ? thread.lastMessageDate < ts : false;
        break;
      }

      case 'after': {
        const ts = parseDateSpecMs(val);
        matched = ts !== null ? thread.lastMessageDate >= ts : false;
        break;
      }

      case 'larger': {
        const bytes = parseSizeBytes(val);
        const totalSize = messages.reduce((sum, m) => sum + m.sizeBytes, 0);
        matched = bytes !== null ? totalSize > bytes : false;
        break;
      }

      case 'smaller': {
        const bytes = parseSizeBytes(val);
        const totalSize = messages.reduce((sum, m) => sum + m.sizeBytes, 0);
        matched = bytes !== null ? totalSize < bytes : false;
        break;
      }

      default:
        matched = false;
    }
  }

  return atom.negated ? !matched : matched;
}

function evalClause(
  clause: QueryClause,
  thread: EmailThread,
  messages: EmailMessage[],
  labels: GmailLabel[],
  now: number
): boolean {
  if (clause.type === 'atom') {
    return matchAtom(clause.atom, thread, messages, labels, now);
  }
  if (clause.type === 'and') {
    if (clause.clauses.length === 0) return true;
    return clause.clauses.every((c) => evalClause(c, thread, messages, labels, now));
  }
  return clause.branches.some((b) => evalClause(b, thread, messages, labels, now));
}

export function matchesParsedQuery(
  thread: EmailThread,
  messages: EmailMessage[],
  parsed: ParsedGmailQuery,
  labels: GmailLabel[],
  now = Date.now()
): boolean {
  const isTrash = thread.labelIds.includes('TRASH');
  const isSpam = thread.labelIds.includes('SPAM');

  if (!parsed.includeTrashAndSpam) {
    if (isTrash && !parsed.includeTrashOnly) return false;
    if (isSpam && !parsed.includeSpamOnly) return false;
  }

  return evalClause(parsed.root, thread, messages, labels, now);
}

/**
 * Strictly chronological search — NEVER uses "Most relevant" or ad injection.
 */
export function searchThreadsChronologically(
  threads: EmailThread[],
  messagesById: Record<string, EmailMessage>,
  rawQuery: string,
  labels: GmailLabel[],
  options?: {
    sortOrder?: 'newest' | 'oldest';
    now?: number;
    accountId?: string;
  }
): EmailThread[] {
  const sortOrder = options?.sortOrder ?? 'newest';
  const now = options?.now ?? Date.now();
  const parsed = parseGmailQuery(rawQuery);

  const filtered = threads.filter((thread) => {
    if (
      options?.accountId &&
      options.accountId !== 'ALL' &&
      thread.accountId !== options.accountId
    ) {
      return false;
    }
    const msgs = thread.messageIds
      .map((id) => messagesById[id])
      .filter((m): m is EmailMessage => Boolean(m));
    return matchesParsedQuery(thread, msgs, parsed, labels, now);
  });

  return [...filtered].sort((a, b) =>
    sortOrder === 'oldest'
      ? a.lastMessageDate - b.lastMessageDate
      : b.lastMessageDate - a.lastMessageDate
  );
}

export function buildQueryFromChips(
  baseQuery: string,
  chips: SearchFilterChips
): string {
  const parts: string[] = [];
  const trimmed = baseQuery.trim();
  if (trimmed) parts.push(trimmed);

  if (chips.from?.trim()) {
    const f = chips.from.trim();
    parts.push(f.includes(' ') ? `from:"${f}"` : `from:${f}`);
  }
  if (chips.hasAttachment) {
    parts.push('has:attachment');
  }
  if (chips.isUnread) {
    parts.push('is:unread');
  }
  if (chips.label?.trim()) {
    const l = chips.label.trim();
    parts.push(l.includes(' ') ? `label:"${l}"` : `label:${l}`);
  }
  if (chips.dateRange) {
    parts.push(`newer_than:${chips.dateRange}`);
  }
  if (chips.hasCue) {
    parts.push('has:cue');
  }

  return parts.join(' ').trim();
}
