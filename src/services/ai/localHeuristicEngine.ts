import {
  EmailMessage,
  EmailThread,
  MagicCueEntity,
  MagicCueSuggestion,
  MagicCueType,
  ThreadSentiment,
  ThreadSummary,
} from '@/types/mail';

export function stripQuotedTextAndSignatures(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^On .+ wrote:\s*$/i.test(trimmed)) break;
    if (/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}$/i.test(trimmed)) {
      break;
    }
    if (trimmed === '--') break;
    if (/^Sent from my (iPhone|iPad|Android|Pixel|Galaxy)/i.test(trimmed)) break;
    if (trimmed.startsWith('>')) continue;
    if (
      /^(To unsubscribe|Unsubscribe|Manage preferences|You are receiving this email because)/i.test(
        trimmed
      )
    ) {
      continue;
    }
    kept.push(line);
  }

  return kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitSentences(text: string): string[] {
  const normalized = text
    .replace(/\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return [];
  return normalized
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
}

function isActionSentence(sentence: string): boolean {
  return /\b(please|could you|can you|let me know|confirm|approve|review|send|reply|submit|rsvp|verify|update|pay|pick up|check in|by (today|tomorrow|friday|monday|eod|end of day|\d{1,2}\/\d{1,2})|deadline|action required|due)\b/i.test(
    sentence
  );
}

/** Builds a normalized deduplication key for a thread action item. */
export function makeActionItemKey(threadId: string, text: string): string {
  return `${threadId}::${text.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/** Extracts concise action-item sentences locally from a thread's messages. */
export function extractActionItemsLocally(
  messages: EmailMessage[],
  maxItems = 3
): string[] {
  const sorted = [...messages].sort((a, b) => a.date - b.date);
  const actionItems: string[] = [];

  for (const m of sorted) {
    const body = stripQuotedTextAndSignatures(m.bodyText || m.snippet || '');
    const sentences = splitSentences(body);
    for (const s of sentences) {
      const clean = s.replace(/\s+/g, ' ').trim();
      if (clean.length > 220) continue;
      if (isActionSentence(clean)) {
        const normalizedAction = clean.replace(/[.]+$/, '');
        if (
          normalizedAction &&
          !actionItems.some(
            (a) => a.toLowerCase() === normalizedAction.toLowerCase()
          )
        ) {
          actionItems.push(normalizedAction);
          if (actionItems.length >= maxItems) {
            return actionItems;
          }
        }
      }
    }
  }

  return actionItems;
}

function isUrgentText(text: string): boolean {
  return /\b(urgent|asap|immediately|critical|outage|incident|overdue|payment failed|delayed|gate change|security alert|suspicious|unauthorized|expires? in)\b/i.test(
    text
  );
}

function inferSentiment(
  messages: EmailMessage[],
  actionItems: string[]
): ThreadSentiment {
  const combined = messages.map((m) => `${m.subject} ${m.bodyText}`).join(' ');
  if (isUrgentText(combined)) return 'urgent';
  if (actionItems.length > 0 || /\?/.test(combined)) return 'action-needed';
  if (
    messages.some((m) =>
      m.labelIds.some((l) =>
        ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS'].includes(l)
      )
    )
  ) {
    return 'fyi';
  }
  return 'informational';
}

export function summarizeThreadLocally(
  thread: EmailThread,
  messages: EmailMessage[]
): ThreadSummary {
  const sorted = [...messages].sort((a, b) => a.date - b.date);
  const cleanedMessages = sorted.map((m) => ({
    sender: m.from.name || m.from.email.split('@')[0],
    body: stripQuotedTextAndSignatures(m.bodyText),
    date: m.date,
  }));

  const actionItems: string[] = [];
  const scoredSentences: Array<{ text: string; score: number; order: number }> = [];
  let order = 0;

  for (let idx = 0; idx < cleanedMessages.length; idx++) {
    const cm = cleanedMessages[idx];
    const isLatest = idx === cleanedMessages.length - 1;
    const sentences = splitSentences(cm.body);

    for (const s of sentences) {
      const clean = s.replace(/\s+/g, ' ').trim();
      if (clean.length > 220) continue;

      if (isActionSentence(clean) && actionItems.length < 4) {
        const normalizedAction = clean.replace(/[.]+$/, '');
        if (!actionItems.some((a) => a.toLowerCase() === normalizedAction.toLowerCase())) {
          actionItems.push(normalizedAction);
        }
      }

      let score = 0;
      if (isLatest) score += 3;
      if (/\d/.test(clean)) score += 2;
      if (isActionSentence(clean)) score += 2.5;
      if (isUrgentText(clean)) score += 3;
      if (/\?$/.test(clean)) score += 2;
      if (/\b(decided|agreed|confirmed|approved|scheduled|flight|hotel|tracking|total|due)\b/i.test(clean)) {
        score += 2;
      }
      if (clean.length >= 25 && clean.length <= 150) score += 1;

      scoredSentences.push({ text: clean, score, order: order++ });
    }
  }

  const uniqueBullets: string[] = [];
  const seenPrefixes = new Set<string>();
  const topScored = [...scoredSentences].sort((a, b) => b.score - a.score);

  for (const item of topScored) {
    const key = item.text.toLowerCase().slice(0, 36);
    if (seenPrefixes.has(key)) continue;
    seenPrefixes.add(key);
    uniqueBullets.push(item.text);
    if (uniqueBullets.length >= 4) break;
  }

  const latest = cleanedMessages[cleanedMessages.length - 1];
  const latestFirstSentence =
    splitSentences(latest?.body ?? '')[0] ||
    thread.snippet ||
    thread.subject;

  const participantNames = Array.from(
    new Set(cleanedMessages.map((c) => c.sender))
  );

  let tldr: string;
  if (cleanedMessages.length > 1) {
    tldr = `${cleanedMessages.length}-message thread (${participantNames.slice(0, 3).join(', ')}): ${latestFirstSentence}`;
  } else {
    tldr = `${latest?.sender ?? 'Sender'}: ${latestFirstSentence}`;
  }
  if (tldr.length > 180) {
    tldr = `${tldr.slice(0, 177).trim()}...`;
  }

  const sentiment = inferSentiment(sorted, actionItems);

  return {
    tldr,
    bullets: uniqueBullets.length > 0 ? uniqueBullets : [thread.snippet || thread.subject],
    actionItems,
    sentiment,
    provider: 'heuristic',
    generatedAt: Date.now(),
    messageCountAtGeneration: sorted.length,
  };
}

function makeCueId(
  type: MagicCueType,
  messageId: string,
  qualifier: string
): string {
  return `cue_${type}_${messageId}_${qualifier.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;
}

const DISALLOWED_ACTION_URL_RE =
  /unsubscribe|opt-?out|manage[-_]?preferences|privacy[-_]?policy|^(?:mailto|javascript|data):/i;
const TRACKING_ANCHOR_RE =
  /\b(track|tracking|parcel|package|shipment|delivery|where\s+is\s+my|view\s+order|order\s+status)\b/i;
const TRACKING_URL_RE =
  /track|tracking|parcel|ship-?track|fedextrack|TrackConfirm|aftership|17track|royalmail\.com|dpd\.|evri\.com|ups\.com|dhl\.|usps\.com|parcelforce|yodel|shop\.app/i;

function sanitizeActionUrl(raw: string): string | undefined {
  if (!raw) return undefined;
  const decoded = raw
    .trim()
    .replace(/&amp;|&#0*38;|&#x0*26;/gi, '&')
    .replace(/^[<'"]+|[>'".,);]+$/g, '');
  if (!/^https?:\/\//i.test(decoded)) return undefined;
  if (DISALLOWED_ACTION_URL_RE.test(decoded)) return undefined;
  return decoded;
}

function stripBasicHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHtmlLinks(
  html?: string
): Array<{ url: string; text: string }> {
  if (!html) return [];
  const links: Array<{ url: string; text: string }> = [];
  const anchorRe =
    /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = match[1] ?? match[2] ?? match[3] ?? '';
    const url = sanitizeActionUrl(rawHref);
    if (!url) continue;
    links.push({ url, text: stripBasicHtml(match[4] ?? '') });
  }
  return links;
}

function extractTextUrls(text: string): string[] {
  const urls: string[] = [];
  const matches = text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? [];
  for (const raw of matches) {
    const url = sanitizeActionUrl(raw);
    if (url) urls.push(url);
  }
  return urls;
}

/** Builds an official carrier tracking URL when a carrier name and tracking code are known. */
export function buildCarrierTrackingUrl(
  carrier: string,
  trackingNumber?: string
): string | undefined {
  const cleanNum = trackingNumber?.trim();
  if (!cleanNum) return undefined;
  const enc = encodeURIComponent(cleanNum);
  const c = carrier.trim().toLowerCase();

  if (c.includes('royal mail')) {
    return `https://www.royalmail.com/track-your-item#/tracking-results/${enc}`;
  }
  if (c.includes('fedex')) {
    return `https://www.fedex.com/fedextrack/?trknbr=${enc}`;
  }
  if (c === 'ups') {
    return `https://www.ups.com/track?tracknum=${enc}`;
  }
  if (c.includes('usps')) {
    return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${enc}`;
  }
  if (c.includes('dhl')) {
    return `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${enc}`;
  }
  if (c.includes('dpd')) {
    return `https://track.dpd.co.uk/search?reference=${enc}`;
  }
  if (c.includes('evri') || c.includes('hermes')) {
    return `https://www.evri.com/track-a-parcel/${enc}`;
  }
  if (c.includes('parcelforce')) {
    return `https://www.parcelforce.com/track-trace?trackNumber=${enc}`;
  }
  if (c.includes('yodel')) {
    return `https://www.yodel.co.uk/tracking/${enc}`;
  }
  if (c === 'tnt') {
    return `https://www.tnt.com/express/en_gb/site/tracking.html?searchType=con&cons=${enc}`;
  }
  if (c.includes('canada post')) {
    return `https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=${enc}`;
  }
  if (c.includes('australia post')) {
    return `https://auspost.com.au/mypost/track/#/details/${enc}`;
  }
  return undefined;
}

/** Extracts the best package tracking link from HTML anchors, text URLs, or carrier templates. */
export function extractTrackingUrlFromMessage(
  message: EmailMessage,
  carrier: string,
  trackingNumber?: string
): string | undefined {
  const htmlLinks = extractHtmlLinks(message.bodyHtml);
  const lowerCarrier = carrier.trim().toLowerCase();
  const lowerTrack = trackingNumber?.trim().toLowerCase();

  let bestUrl: string | undefined;
  let bestScore = 0;

  for (const link of htmlLinks) {
    let score = 0;
    if (lowerTrack && link.url.toLowerCase().includes(lowerTrack)) score += 5;
    if (TRACKING_ANCHOR_RE.test(link.text)) score += 4;
    if (TRACKING_URL_RE.test(link.url)) score += 3;
    if (lowerCarrier && link.text.toLowerCase().includes(lowerCarrier)) {
      score += 1;
    }
    if (score > bestScore && score >= 3) {
      bestScore = score;
      bestUrl = link.url;
    }
  }
  if (bestUrl) return bestUrl;

  const textUrls = extractTextUrls(message.bodyText);
  for (const url of textUrls) {
    let score = 0;
    if (lowerTrack && url.toLowerCase().includes(lowerTrack)) score += 5;
    if (TRACKING_URL_RE.test(url)) score += 3;
    if (score > bestScore && score >= 3) {
      bestScore = score;
      bestUrl = url;
    }
  }
  if (bestUrl) return bestUrl;

  return buildCarrierTrackingUrl(carrier, trackingNumber);
}

function extractActionLinkFromMessage(
  message: EmailMessage,
  anchorPattern: RegExp,
  urlPattern: RegExp
): string | undefined {
  const htmlLinks = extractHtmlLinks(message.bodyHtml);
  let bestUrl: string | undefined;
  let bestScore = 0;

  for (const link of htmlLinks) {
    let score = 0;
    if (anchorPattern.test(link.text)) score += 4;
    if (urlPattern.test(link.url)) score += 2;
    if (score > bestScore && score >= 3) {
      bestScore = score;
      bestUrl = link.url;
    }
  }
  if (bestUrl) return bestUrl;

  for (const url of extractTextUrls(message.bodyText)) {
    if (urlPattern.test(url)) return url;
  }
  return undefined;
}

function defaultActionLabelForType(type: MagicCueType): string {
  switch (type) {
    case 'package':
      return 'Track package';
    case 'flight':
      return 'Manage flight';
    case 'hotel':
      return 'View booking';
    case 'bill':
      return 'View invoice';
    case 'event':
      return 'Join meeting';
    default:
      return 'Open link';
  }
}

/**
 * Resolves a clickable external action URL for a Magic Cue entity,
 * supporting both newly extracted cues and previously cached cues lacking `actionUrl`.
 */
export function resolveMagicCueAction(
  cue: MagicCueEntity,
  sourceMessage?: EmailMessage
): { url: string; label: string } | null {
  const defaultLabel = defaultActionLabelForType(cue.type);
  if (cue.actionUrl) {
    const safe = sanitizeActionUrl(cue.actionUrl);
    if (safe) {
      return { url: safe, label: cue.actionLabel || defaultLabel };
    }
  }

  if (cue.type === 'package') {
    const carrier = cue.metadata.carrier || '';
    const tracking = cue.confirmationCode || cue.metadata.tracking || undefined;
    const resolved = sourceMessage
      ? extractTrackingUrlFromMessage(sourceMessage, carrier, tracking)
      : buildCarrierTrackingUrl(carrier, tracking);
    if (resolved) {
      return { url: resolved, label: 'Track package' };
    }
  } else if (cue.type === 'flight' && sourceMessage) {
    const resolved = extractActionLinkFromMessage(
      sourceMessage,
      /\b(check-?in|manage(?:\s+your)?\s+booking|view\s+booking|boarding|itinerary)\b/i,
      /check-?in|manage|booking|itinerary|boarding/i
    );
    if (resolved) return { url: resolved, label: 'Manage flight' };
  } else if (cue.type === 'hotel' && sourceMessage) {
    const resolved = extractActionLinkFromMessage(
      sourceMessage,
      /\b(view\s+reservation|manage(?:\s+your)?\s+booking|hotel\s+details|view\s+booking)\b/i,
      /reservation|booking|itinerary/i
    );
    if (resolved) return { url: resolved, label: 'View booking' };
  } else if (cue.type === 'bill' && sourceMessage) {
    const resolved = extractActionLinkFromMessage(
      sourceMessage,
      /\b(pay\s+(?:now|bill|invoice)|view\s+(?:invoice|bill|statement))\b/i,
      /invoice|billing|statement|payment|pay/i
    );
    if (resolved) return { url: resolved, label: 'View invoice' };
  } else if (cue.type === 'event' && cue.metadata.link) {
    const safe = sanitizeActionUrl(cue.metadata.link);
    if (safe) return { url: safe, label: 'Join meeting' };
  }

  return null;
}

const AIRLINE_MAP: Record<string, string> = {
  BA: 'British Airways',
  UA: 'United Airlines',
  AA: 'American Airlines',
  DL: 'Delta Air Lines',
  VS: 'Virgin Atlantic',
  LH: 'Lufthansa',
  AF: 'Air France',
  EK: 'Emirates',
  SQ: 'Singapore Airlines',
  B6: 'JetBlue',
  WN: 'Southwest',
  AS: 'Alaska Airlines',
};

export function extractMagicCuesLocally(message: EmailMessage): MagicCueEntity[] {
  const cues: MagicCueEntity[] = [];
  const text = `${message.subject}\n${stripQuotedTextAndSignatures(message.bodyText)}`;
  const senderLabel = message.from.name || message.from.email;
  const senderLower = `${message.from.name} ${message.from.email}`.toLowerCase();

  // Skip obvious promo noise for personal cues unless explicitly transactional
  const isPromo = message.labelIds.includes('CATEGORY_PROMOTIONS');

  // 1. Flight extractor
  const flightMatch = text.match(
    /\b(BA|UA|AA|DL|VS|LH|AF|EK|SQ|B6|WN|AS)\s?-?(\d{2,4})\b/
  );
  const routeMatch = text.match(
    /\b([A-Z]{3})\s*(?:->|→|–|-|to)\s*([A-Z]{3})\b/
  );
  if (flightMatch && (routeMatch || /\b(flight|boarding|terminal|gate|departure|arrival|pnr|booking ref)\b/i.test(text))) {
    const airlineCode = flightMatch[1];
    const flightNum = `${airlineCode} ${flightMatch[2]}`;
    const airlineName = AIRLINE_MAP[airlineCode] || airlineCode;
    const pnrMatch = text.match(
      /(?:booking\s*(?:ref(?:erence)?|code)|confirmation(?:\s*(?:code|number|#))?|pnr|record\s*locator)[:\s#]+([A-Z0-9]{5,8})\b/i
    );
    const dateTimeMatch = text.match(
      /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:,?\s*\d{4})?(?:\s*(?:at|,)?\s*\d{1,2}:\d{2}\s*(?:AM|PM)?)?)/i
    );
    const arrivalMatch = text.match(
      /(?:arrives?|landing|lands?)\s*(?:at\s*)?(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i
    );
    const gateMatch = text.match(/\bGate\s+([A-Z]?\d{1,3})\b/i);
    const terminalMatch = text.match(/\bTerminal\s+([A-Z0-9]{1,3})\b/i);
    const delayedMatch = text.match(
      /\b(delayed(?:\s+by\s+\d+\s*(?:min|mins|minutes|hr|hours))?|gate change|boarding now)\b/i
    );

    const route = routeMatch ? `${routeMatch[1]} → ${routeMatch[2]}` : '';
    const dateStr = dateTimeMatch ? dateTimeMatch[1].trim() : '';
    const code = pnrMatch ? pnrMatch[1].toUpperCase() : undefined;
    const statusBadge = delayedMatch
      ? delayedMatch[1]
      : gateMatch
        ? `Gate ${gateMatch[1]}`
        : terminalMatch
          ? `Terminal ${terminalMatch[1]}`
          : 'Confirmed';

    const subtitleParts = [
      route,
      dateStr,
      arrivalMatch ? `Arrives ${arrivalMatch[1]}` : '',
      code ? `Ref ${code}` : '',
    ].filter(Boolean);
    const flightActionUrl = extractActionLinkFromMessage(
      message,
      /\b(check-?in|manage(?:\s+your)?\s+booking|view\s+booking|boarding|itinerary)\b/i,
      /check-?in|manage|booking|itinerary|boarding/i
    );

    cues.push({
      id: makeCueId('flight', message.id, flightNum),
      type: 'flight',
      title: `${airlineName} ${flightNum}${route ? ` · ${route}` : ''}`,
      subtitle: subtitleParts.join(' · ') || 'Flight itinerary',
      sourceThreadId: message.threadId,
      sourceMessageId: message.id,
      sourceSender: senderLabel,
      extractedAt: message.date,
      eventDateText: dateStr || undefined,
      confirmationCode: code,
      copyValue: code || flightNum,
      location: routeMatch ? routeMatch[2] : undefined,
      statusBadge,
      isUrgent: Boolean(delayedMatch),
      actionUrl: flightActionUrl,
      actionLabel: flightActionUrl ? 'Manage flight' : undefined,
      keywords: [
        'flight',
        'fly',
        'land',
        'landing',
        'airport',
        'arrival',
        'departure',
        'terminal',
        'gate',
        flightNum.toLowerCase(),
        airlineName.toLowerCase(),
        ...(routeMatch ? [routeMatch[1].toLowerCase(), routeMatch[2].toLowerCase()] : []),
      ],
      metadata: {
        flightNumber: flightNum,
        airline: airlineName,
        route,
        date: dateStr,
        arrival: arrivalMatch?.[1] ?? '',
        gate: gateMatch?.[1] ?? '',
        terminal: terminalMatch?.[1] ?? '',
        confirmation: code ?? '',
      },
    });
  }

  // 2. Hotel extractor
  if (
    !isPromo &&
    /\b(hotel|check-?in|check-?out|resort|inn|suites)\b/i.test(text)
  ) {
    const hotelNameMatch =
      text.match(
        /\b(Hotel\s+[A-Z][A-Za-z0-9&'\-]{1,24}(?:\s+[A-Z][A-Za-z0-9&'\-]{1,20}){0,3})/
      ) ||
      text.match(
        /\b([A-Z][A-Za-z0-9&'\-]{1,20}(?:\s+[A-Z][A-Za-z0-9&'\-]{1,20}){0,2}\s+(?:Hotel|Resort|Inn|Suites))\b/
      );
    const checkInMatch = text.match(
      /check-?in[:\s]+([A-Za-z]+\s+\d{1,2}(?:,?\s*\d{4})?(?:\s*\([^)]+\))?)/i
    );
    const checkOutMatch = text.match(
      /check-?out[:\s]+([A-Za-z]+\s+\d{1,2}(?:,?\s*\d{4})?(?:\s*\([^)]+\))?)/i
    );
    const confMatch = text.match(
      /(?:confirmation(?:\s*(?:code|number|#))?|booking\s*(?:id|#|ref))[:\s#]+([A-Z0-9\-]{5,14})\b/i
    );
    const addressMatch = text.match(
      /address[:\s]+([^\n]{6,70})/i
    );

    if (hotelNameMatch && (checkInMatch || confMatch)) {
      const hotelName = hotelNameMatch
        ? hotelNameMatch[1].trim()
        : message.from.name || 'Hotel Reservation';
      const code = confMatch ? confMatch[1].toUpperCase() : undefined;
      const address = addressMatch ? addressMatch[1].trim() : undefined;
      const datesText =
        checkInMatch && checkOutMatch
          ? `${checkInMatch[1]} – ${checkOutMatch[1]}`
          : checkInMatch
            ? `Check-in ${checkInMatch[1]}`
            : '';

      const hotelActionUrl = extractActionLinkFromMessage(
        message,
        /\b(view\s+reservation|manage(?:\s+your)?\s+booking|hotel\s+details|view\s+booking)\b/i,
        /reservation|booking|itinerary/i
      );

      cues.push({
        id: makeCueId('hotel', message.id, hotelName),
        type: 'hotel',
        title: hotelName,
        subtitle: [datesText, address, code ? `Conf ${code}` : '']
          .filter(Boolean)
          .join(' · '),
        sourceThreadId: message.threadId,
        sourceMessageId: message.id,
        sourceSender: senderLabel,
        extractedAt: message.date,
        eventDateText: datesText || undefined,
        confirmationCode: code,
        copyValue: code || address || hotelName,
        location: address,
        statusBadge: 'Confirmed',
        actionUrl: hotelActionUrl,
        actionLabel: hotelActionUrl ? 'View booking' : undefined,
        keywords: [
          'hotel',
          'stay',
          'staying',
          'check-in',
          'checkin',
          'accommodation',
          'room',
          hotelName.toLowerCase(),
          ...(address ? address.toLowerCase().split(/\W+/).filter((w) => w.length > 2) : []),
        ],
        metadata: {
          hotelName,
          checkIn: checkInMatch?.[1] ?? '',
          checkOut: checkOutMatch?.[1] ?? '',
          address: address ?? '',
          confirmation: code ?? '',
        },
      });
    }
  }

  // 3. Package / Shipment extractor
  const carrierMatch = text.match(
    /\b(FedEx|UPS|USPS|DHL|Amazon|Royal Mail|DPD|Evri|Hermes|Parcelforce|Yodel|TNT|Canada Post|Australia Post|OnTrac|LaserShip|GLS)\b/i
  );
  const trackingMatch =
    text.match(
      /(?:tracking(?:\s*(?:number|#|id|ref))?|parcel\s*(?:#|id|ref)|package\s*#)[:\s#]*([A-Z0-9\-]{8,26})\b/i
    ) ||
    text.match(/\b([A-Z]{2}\d{9}GB)\b/) ||
    text.match(/\b(1Z[A-Z0-9]{16})\b/i);
  if (
    carrierMatch &&
    (trackingMatch ||
      /\b(out for delivery|delivered|shipped|in transit|arriving today|package)\b/i.test(
        text
      ))
  ) {
    const carrier = carrierMatch[1];
    const tracking = trackingMatch ? trackingMatch[1] : undefined;
    const statusMatch = text.match(
      /\b(Out for delivery|Delivered|In transit|Arriving today|Shipped)\b/i
    );
    const etaMatch = text.match(
      /(?:expected|estimated|arriving|delivery window)[:\s]+([^\n.]{4,45})/i
    );
    const status = statusMatch ? statusMatch[1] : 'In transit';
    const trackingUrl = extractTrackingUrlFromMessage(message, carrier, tracking);

    cues.push({
      id: makeCueId('package', message.id, tracking || carrier),
      type: 'package',
      title: `${carrier} Package${tracking ? ` (${tracking})` : ''}`,
      subtitle: [status, etaMatch ? etaMatch[1].trim() : '']
        .filter(Boolean)
        .join(' · '),
      sourceThreadId: message.threadId,
      sourceMessageId: message.id,
      sourceSender: senderLabel,
      extractedAt: message.date,
      eventDateText: etaMatch?.[1]?.trim(),
      confirmationCode: tracking,
      copyValue: tracking,
      statusBadge: status,
      isUrgent: /out for delivery|arriving today/i.test(status),
      actionUrl: trackingUrl,
      actionLabel: trackingUrl ? 'Track package' : undefined,
      keywords: [
        'package',
        'delivery',
        'tracking',
        'shipment',
        'order',
        carrier.toLowerCase(),
        ...(tracking ? [tracking.toLowerCase()] : []),
      ],
      metadata: {
        carrier,
        tracking: tracking ?? '',
        status,
        eta: etaMatch?.[1]?.trim() ?? '',
        trackingUrl: trackingUrl ?? '',
      },
    });
  }

  // 4. OTP / Verification Code extractor
  const otpMatch =
    text.match(
      /(?:verification\s*code|security\s*code|one-?time\s*(?:passcode|code|password)|2fa\s*code|login\s*code|otp)[:\s\-is]*([0-9]{4,8})\b/i
    ) ||
    text.match(/\b([0-9]{6})\b(?=[^\n]{0,40}\b(?:code|verify|expires|authentication|2fa)\b)/i);

  if (otpMatch) {
    const code = otpMatch[1];
    const service =
      message.from.name?.replace(/\s*(security|support|auth|no-?reply)$/i, '').trim() ||
      message.from.email.split('@')[1]?.split('.')[0] ||
      'Account';
    const expiresMatch = text.match(/expires?\s+in\s+(\d+\s*(?:minutes?|mins?|seconds?))/i);

    cues.push({
      id: makeCueId('otp', message.id, code),
      type: 'otp',
      title: `${service} Code: ${code}`,
      subtitle: expiresMatch
        ? `Expires in ${expiresMatch[1]} · Tap to copy`
        : 'One-time verification code · Tap to copy',
      sourceThreadId: message.threadId,
      sourceMessageId: message.id,
      sourceSender: senderLabel,
      extractedAt: message.date,
      confirmationCode: code,
      copyValue: code,
      statusBadge: '2FA Code',
      isUrgent: true,
      keywords: ['code', 'otp', '2fa', 'verification', 'login', service.toLowerCase()],
      metadata: {
        service,
        code,
        expiresIn: expiresMatch?.[1] ?? '',
      },
    });
  }

  // 5. Bill / Invoice extractor
  if (
    !isPromo &&
    /\b(invoice|bill|statement|amount due|payment due|payment failed|autopay|balance due)\b/i.test(
      text
    )
  ) {
    const amountMatch = text.match(/([$£€]\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/);
    const dueMatch = text.match(
      /(?:due(?:\s*date|\s*by|\s*on)?|charged on)[:\s]+([A-Za-z]+\s+\d{1,2}(?:,?\s*\d{4})?|\d{4}-\d{2}-\d{2})/i
    );
    const isOverdue = /\b(overdue|payment failed|past due|action required)\b/i.test(
      text
    );
    if (amountMatch) {
      const amount = amountMatch[1].replace(/\s+/g, '');
      const vendor = message.from.name || message.from.email.split('@')[1] || 'Billing';
      const billActionUrl = extractActionLinkFromMessage(
        message,
        /\b(pay\s+(?:now|bill|invoice)|view\s+(?:invoice|bill|statement))\b/i,
        /invoice|billing|statement|payment|pay/i
      );
      cues.push({
        id: makeCueId('bill', message.id, amount),
        type: 'bill',
        title: `${vendor} · ${amount}`,
        subtitle: [
          dueMatch ? `Due ${dueMatch[1]}` : 'Statement available',
          isOverdue ? 'Attention needed' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        sourceThreadId: message.threadId,
        sourceMessageId: message.id,
        sourceSender: senderLabel,
        extractedAt: message.date,
        eventDateText: dueMatch?.[1],
        amount,
        copyValue: amount,
        statusBadge: isOverdue ? 'Payment Alert' : 'Bill Due',
        isUrgent: isOverdue,
        actionUrl: billActionUrl,
        actionLabel: billActionUrl ? 'View invoice' : undefined,
        keywords: ['bill', 'invoice', 'payment', 'due', 'amount', vendor.toLowerCase()],
        metadata: {
          vendor,
          amount,
          dueDate: dueMatch?.[1] ?? '',
        },
      });
    }
  }

  // 6. Appointment / Event extractor
  if (
    !isPromo &&
    /\b(appointment|meeting|calendar invite|zoom|google meet|dentist|doctor|interview)\b/i.test(
      text
    )
  ) {
    const whenMatch = text.match(
      /\b((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+(?:[A-Za-z]+\s+\d{1,2}|\d{1,2}\/\d{1,2})(?:\s*(?:at|,)?\s*\d{1,2}:\d{2}\s*(?:AM|PM)?)?)/i
    );
    const locMatch = text.match(/(?:location|where|office|address)[:\s]+([^\n]{4,60})/i);
    const meetMatch = text.match(
      /(https:\/\/(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|[\w.-]+\.webex\.com)\/\S+)/i
    );
    const cleanMeetUrl = meetMatch?.[1]
      ? sanitizeActionUrl(meetMatch[1])
      : undefined;
    if (whenMatch || cleanMeetUrl) {
      const titleClean = message.subject
        .replace(/^(Re|Fwd|Invitation):\s*/i, '')
        .slice(0, 56);
      cues.push({
        id: makeCueId('event', message.id, titleClean),
        type: 'event',
        title: titleClean || 'Upcoming Event',
        subtitle: [
          whenMatch?.[1],
          locMatch?.[1]?.trim() || (cleanMeetUrl ? 'Video call link' : ''),
        ]
          .filter(Boolean)
          .join(' · '),
        sourceThreadId: message.threadId,
        sourceMessageId: message.id,
        sourceSender: senderLabel,
        extractedAt: message.date,
        eventDateText: whenMatch?.[1],
        location: locMatch?.[1]?.trim() || cleanMeetUrl,
        copyValue: cleanMeetUrl || locMatch?.[1]?.trim(),
        statusBadge: 'Event',
        actionUrl: cleanMeetUrl,
        actionLabel: cleanMeetUrl ? 'Join meeting' : undefined,
        keywords: [
          'appointment',
          'meeting',
          'event',
          'calendar',
          'schedule',
          ...(senderLower.includes('dentist') ? ['dentist'] : []),
        ],
        metadata: {
          when: whenMatch?.[1] ?? '',
          location: locMatch?.[1]?.trim() ?? '',
          link: cleanMeetUrl ?? '',
        },
      });
    }
  }

  return cues;
}

function buildCueInsertText(cue: MagicCueEntity): string {
  switch (cue.type) {
    case 'flight': {
      const { flightNumber, route, date, arrival, confirmation, terminal, gate } =
        cue.metadata;
      const bits = [
        flightNumber ? `I'm on ${flightNumber}` : cue.title,
        route ? `(${route})` : '',
        date ? `on ${date}` : '',
        arrival ? `landing around ${arrival}` : '',
        terminal ? `Terminal ${terminal}` : '',
        gate ? `Gate ${gate}` : '',
        confirmation ? `— booking ref ${confirmation}` : '',
      ].filter(Boolean);
      return `${bits.join(' ')}.`;
    }
    case 'hotel': {
      const { hotelName, address, checkIn, checkOut, confirmation } =
        cue.metadata;
      const bits = [
        `I'm staying at ${hotelName || cue.title}`,
        address ? `(${address})` : '',
        checkIn && checkOut ? `from ${checkIn} to ${checkOut}` : '',
        confirmation ? `— confirmation ${confirmation}` : '',
      ].filter(Boolean);
      return `${bits.join(' ')}.`;
    }
    case 'package': {
      const { carrier, tracking, status, eta } = cue.metadata;
      return `${carrier || 'Package'} tracking ${tracking || ''} — currently ${status || 'in transit'}${eta ? ` (${eta})` : ''}.`.trim();
    }
    case 'event': {
      return `${cue.title}${cue.eventDateText ? ` on ${cue.eventDateText}` : ''}${cue.location ? ` at ${cue.location}` : ''}.`;
    }
    case 'bill': {
      return `${cue.title}${cue.eventDateText ? ` (due ${cue.eventDateText})` : ''}.`;
    }
    default:
      return `${cue.title}: ${cue.subtitle}`;
  }
}

interface CueIntentTrigger {
  type: MagicCueType;
  regex: RegExp;
  label: string;
}

const CUE_INTENT_TRIGGERS: CueIntentTrigger[] = [
  {
    type: 'flight',
    regex: /\b(flight|fly|flying|land|landing|airport|pick you up|arrival|terminal|gate|airline|sfo|lhr|jfk)\b/i,
    label: 'Flight question detected',
  },
  {
    type: 'hotel',
    regex: /\b(hotel|staying|stay|accommodation|address|check-?in|where are you staying)\b/i,
    label: 'Hotel question detected',
  },
  {
    type: 'package',
    regex: /\b(tracking|package|delivery|delivered|shipment|fedex|ups|usps|dhl|order status)\b/i,
    label: 'Package tracking context detected',
  },
  {
    type: 'event',
    regex: /\b(appointment|meeting|schedule|calendar|time are we|when are you free|dentist|interview)\b/i,
    label: 'Event schedule context detected',
  },
  {
    type: 'bill',
    regex: /\b(invoice|bill|amount due|total due|receipt|aws|utility)\b/i,
    label: 'Billing reference detected',
  },
];

export function findCrossEmailMagicCues(
  queryText: string,
  currentThreadId: string | undefined,
  allThreads: EmailThread[]
): MagicCueSuggestion[] {
  const cleanText = stripQuotedTextAndSignatures(queryText).trim();
  if (!cleanText) return [];
  const lower = cleanText.toLowerCase();

  const triggeredTypes = new Map<MagicCueType, string>();
  for (const trig of CUE_INTENT_TRIGGERS) {
    if (trig.regex.test(cleanText)) {
      triggeredTypes.set(trig.type, trig.label);
    }
  }

  // Skip cross-email suggestions for transactional OTP / login verification alerts
  const isOtpAlert =
    /\b(verification\s*code|login\s*code|security\s*code|one-?time\s*(?:code|passcode|password)|2fa\s*code)\b/i.test(
      cleanText
    );
  if (isOtpAlert && triggeredTypes.size === 0) {
    return [];
  }

  // Match explicit booking/confirmation reference requests without falsely matching generic "code"
  const asksConfirmation =
    /\b(confirmation\s*(?:code|number|#)|booking\s*(?:ref(?:erence)?|code|number)|record\s*locator|pnr)\b/i.test(
      cleanText
    );

  if (triggeredTypes.size === 0 && !asksConfirmation) {
    return [];
  }

  const queryWords = new Set(
    lower
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
  );

  const candidates: MagicCueSuggestion[] = [];
  const seenCueIds = new Set<string>();

  for (const thread of allThreads) {
    if (currentThreadId && thread.id === currentThreadId) continue;
    if (thread.labelIds.includes('TRASH') || thread.labelIds.includes('SPAM')) {
      continue;
    }

    for (const cue of thread.magicCues) {
      if (seenCueIds.has(cue.id)) continue;

      const typeMatched = triggeredTypes.has(cue.type);
      const confMatched = asksConfirmation && Boolean(cue.confirmationCode);
      if (!typeMatched && !confMatched) continue;

      // Never auto-suggest OTP codes in replies
      if (cue.type === 'otp') continue;

      let overlap = 0;
      for (const kw of cue.keywords) {
        if (queryWords.has(kw.toLowerCase())) overlap++;
      }

      const confidence = Math.min(0.99, 0.72 + overlap * 0.08 + (typeMatched ? 0.1 : 0));
      seenCueIds.add(cue.id);
      candidates.push({
        id: `sug_${cue.id}`,
        entity: cue,
        reason: `From ${cue.sourceSender} · ${triggeredTypes.get(cue.type) ?? 'Matching confirmation'}`,
        insertText: buildCueInsertText(cue),
        confidence,
      });
    }
  }

  const sorted = candidates.sort(
    (a, b) =>
      b.confidence - a.confidence || b.entity.extractedAt - a.entity.extractedAt
  );
  const deduped: MagicCueSuggestion[] = [];
  const seenCodeKeys = new Set<string>();
  for (const item of sorted) {
    const code = item.entity.confirmationCode?.trim().toLowerCase();
    const codeKey = code ? `${item.entity.type}:${code}` : null;
    if (codeKey && seenCodeKeys.has(codeKey)) continue;
    if (codeKey) seenCodeKeys.add(codeKey);
    deduped.push(item);
    if (deduped.length >= 4) break;
  }

  return deduped;
}

export function generateSmartRepliesLocally(
  thread: EmailThread,
  messages: EmailMessage[],
  crossEmailSuggestions: MagicCueSuggestion[]
): string[] {
  const latest = messages[messages.length - 1];
  const cleanBody = latest ? stripQuotedTextAndSignatures(latest.bodyText) : '';
  const replies: string[] = [];

  if (crossEmailSuggestions.length > 0) {
    if (crossEmailSuggestions.length >= 2) {
      const combined = crossEmailSuggestions
        .slice(0, 2)
        .map((s) => s.insertText)
        .join(' ');
      replies.push(combined);
    } else {
      replies.push(crossEmailSuggestions[0].insertText);
    }
  }

  if (/\?/i.test(cleanBody)) {
    if (/\b(meet|call|time|tuesday|wednesday|thursday|friday|tomorrow|schedule)\b/i.test(cleanBody)) {
      replies.push('That time works great for me — see you then!');
    } else if (/\b(approve|looks good|sign off|review|pr|architecture)\b/i.test(cleanBody)) {
      replies.push('Looks good to me — approved! Let me know if you need anything else.');
    } else {
      replies.push('Thanks for reaching out — I will take a look and get back to you shortly.');
    }
  }

  if (/\b(thanks|thank you|appreciate)\b/i.test(cleanBody)) {
    replies.push("You're very welcome! Happy to help.");
  }

  if (replies.length < 3) {
    replies.push('Got it, thanks for the update!');
  }
  if (replies.length < 3) {
    replies.push('Sounds good — let’s move forward with that.');
  }

  return Array.from(new Set(replies)).slice(0, 3);
}

export function polishDraftLocally(
  bodyText: string,
  tone: 'concise' | 'professional' | 'friendly'
): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return bodyText;

  if (tone === 'concise') {
    const sentences = splitSentences(trimmed);
    const short = sentences.slice(0, 3).join(' ');
    return short || trimmed;
  }

  if (tone === 'professional') {
    const hasGreeting = /^(hi|hello|dear)\b/i.test(trimmed);
    const hasSignoff = /(best|regards|sincerely|thanks)[,.!]?\s*$/i.test(trimmed);
    const body = trimmed.replace(/\b(hey|yeah|nope|asap)\b/gi, (m) => {
      switch (m.toLowerCase()) {
        case 'hey':
          return 'Hello';
        case 'yeah':
          return 'Yes';
        case 'nope':
          return 'No';
        case 'asap':
          return 'at your earliest convenience';
        default:
          return m;
      }
    });
    return `${hasGreeting ? '' : 'Hello,\n\n'}${body}${hasSignoff ? '' : '\n\nBest regards,'}`;
  }

  // friendly
  const hasGreeting = /^(hi|hey|hello)\b/i.test(trimmed);
  const hasSignoff = /(cheers|thanks|best|warmly)[,!.]?\s*$/i.test(trimmed);
  return `${hasGreeting ? '' : 'Hi there!\n\n'}${trimmed}${hasSignoff ? '' : '\n\nThanks so much!'}`;
}
