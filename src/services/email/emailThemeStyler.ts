import { ThemeTokens } from '@/theme/colors';

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED_CSS_COLORS: Record<string, RgbaColor> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  snow: { r: 255, g: 250, b: 250, a: 1 },
  ivory: { r: 255, g: 255, b: 240, a: 1 },
  whitesmoke: { r: 245, g: 245, b: 245, a: 1 },
  ghostwhite: { r: 248, g: 248, b: 255, a: 1 },
  aliceblue: { r: 240, g: 248, b: 255, a: 1 },
  azure: { r: 240, g: 255, b: 255, a: 1 },
  mintcream: { r: 245, g: 255, b: 250, a: 1 },
  honeydew: { r: 240, g: 255, b: 240, a: 1 },
  seashell: { r: 255, g: 245, b: 238, a: 1 },
  linen: { r: 250, g: 240, b: 230, a: 1 },
  beige: { r: 245, g: 245, b: 220, a: 1 },
  cornsilk: { r: 255, g: 248, b: 220, a: 1 },
  lavender: { r: 230, g: 230, b: 250, a: 1 },
  gainsboro: { r: 220, g: 220, b: 220, a: 1 },
  lightgray: { r: 211, g: 211, b: 211, a: 1 },
  lightgrey: { r: 211, g: 211, b: 211, a: 1 },
  silver: { r: 192, g: 192, b: 192, a: 1 },
  darkgray: { r: 169, g: 169, b: 169, a: 1 },
  darkgrey: { r: 169, g: 169, b: 169, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  dimgray: { r: 105, g: 105, b: 105, a: 1 },
  dimgrey: { r: 105, g: 105, b: 105, a: 1 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  navy: { r: 0, g: 0, b: 128, a: 1 },
  darkblue: { r: 0, g: 0, b: 139, a: 1 },
  mediumblue: { r: 0, g: 0, b: 205, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  royalblue: { r: 65, g: 105, b: 225, a: 1 },
  steelblue: { r: 70, g: 130, b: 180, a: 1 },
  dodgerblue: { r: 30, g: 144, b: 255, a: 1 },
  red: { r: 255, g: 0, b: 0, a: 1 },
  darkred: { r: 139, g: 0, b: 0, a: 1 },
  crimson: { r: 220, g: 20, b: 60, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  darkgreen: { r: 0, g: 100, b: 0, a: 1 },
  forestgreen: { r: 34, g: 139, b: 34, a: 1 },
  yellow: { r: 255, g: 255, b: 0, a: 1 },
  gold: { r: 255, g: 215, b: 0, a: 1 },
  orange: { r: 255, g: 165, b: 0, a: 1 },
  purple: { r: 128, g: 0, b: 128, a: 1 },
  windowtext: { r: 0, g: 0, b: 0, a: 1 },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function parseChannel(token: string, max = 255): number | null {
  const t = token.trim();
  if (t.endsWith('%')) {
    const pct = Number(t.slice(0, -1));
    if (!Number.isFinite(pct)) return null;
    return clamp((pct / 100) * max, 0, max);
  }
  const num = Number(t);
  if (!Number.isFinite(num)) return null;
  return clamp(num, 0, max);
}

function parseAlpha(token: string): number | null {
  const t = token.trim();
  if (t.endsWith('%')) {
    const pct = Number(t.slice(0, -1));
    if (!Number.isFinite(pct)) return null;
    return clamp(pct / 100, 0, 1);
  }
  const num = Number(t);
  if (!Number.isFinite(num)) return null;
  return clamp(num, 0, 1);
}

/** Parses hex, rgb/rgba, hsl/hsla, and common named CSS colors into RGBA channels. */
export function parseCssColor(input: string): RgbaColor | null {
  if (!input) return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  if (NAMED_CSS_COLORS[trimmed]) {
    return { ...NAMED_CSS_COLORS[trimmed] };
  }

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (!/^[0-9a-f]+$/i.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r, g, b, a };
    }
    return null;
  }

  const rgbMatch = trimmed.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const inner = rgbMatch[1].trim();
    const parts = inner.includes(',')
      ? inner.split(',')
      : inner.replace(/\//g, ' ').trim().split(/\s+/);
    if (parts.length < 3 || parts.length > 4) return null;
    const r = parseChannel(parts[0]);
    const g = parseChannel(parts[1]);
    const b = parseChannel(parts[2]);
    const a = parts[3] !== undefined ? parseAlpha(parts[3]) : 1;
    if (r === null || g === null || b === null || a === null) return null;
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a };
  }

  const hslMatch = trimmed.match(/^hsla?\(([^)]+)\)$/);
  if (hslMatch) {
    const inner = hslMatch[1].trim();
    const parts = inner.includes(',')
      ? inner.split(',')
      : inner.replace(/\//g, ' ').trim().split(/\s+/);
    if (parts.length < 3 || parts.length > 4) return null;
    const hRaw = parts[0].trim().replace(/deg$/i, '');
    const h = Number(hRaw);
    const sStr = parts[1].trim();
    const lStr = parts[2].trim();
    if (!Number.isFinite(h) || !sStr.endsWith('%') || !lStr.endsWith('%')) {
      return null;
    }
    const s = clamp(Number(sStr.slice(0, -1)) / 100, 0, 1);
    const l = clamp(Number(lStr.slice(0, -1)) / 100, 0, 1);
    const a = parts[3] !== undefined ? parseAlpha(parts[3]) : 1;
    if (Number.isNaN(s) || Number.isNaN(l) || a === null) return null;
    const rgb = hslToRgb(((h % 360) + 360) % 360, s, l);
    return { ...rgb, a };
  }

  return null;
}

export function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: h * 60, s, l };
}

export function hslToRgb(
  h: number,
  s: number,
  l: number
): { r: number; g: number; b: number } {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hn = (((h % 360) + 360) % 360) / 360;
  return {
    r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hn) * 255),
    b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  };
}

function toHex2(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
}

export function hslToHex(h: number, s: number, l: number): string {
  const { r, g, b } = hslToRgb(h, s, l);
  return `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
}

function formatRgba(r: number, g: number, b: number, a: number): string {
  if (a >= 0.999) {
    return `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
  }
  const roundedA = Math.round(a * 100) / 100;
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${roundedA})`;
}

function formatHexWithAlpha(hexColor: string, alpha: number): string {
  if (alpha >= 0.999) return hexColor;
  const parsed = parseCssColor(hexColor);
  if (!parsed) return hexColor;
  return formatRgba(parsed.r, parsed.g, parsed.b, alpha);
}

/** Computes WCAG relative luminance in [0, 1]. */
export function relativeLuminance(r: number, g: number, b: number): number {
  const linearize = (c: number) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
  );
}

/** Computes WCAG contrast ratio between two opaque RGB colors in [1, 21]. */
export function contrastRatio(fg: RgbaColor, bg: RgbaColor): number {
  const l1 = relativeLuminance(fg.r, fg.g, fg.b);
  const l2 = relativeLuminance(bg.r, bg.g, bg.b);
  const brighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (brighter + 0.05) / (darker + 0.05);
}

/**
 * Remaps light neutral and pastel email backgrounds into dark theme surfaces
 * while leaving brand CTA buttons and already-dark banners untouched.
 */
export function transformBackgroundForDark(
  colorStr: string,
  theme: ThemeTokens
): string | null {
  const parsed = parseCssColor(colorStr);
  if (!parsed || parsed.a < 0.08) return null;

  const { h, s, l } = rgbToHsl(parsed.r, parsed.g, parsed.b);

  if (l >= 0.965 && s <= 0.25) {
    return formatHexWithAlpha(theme.surface, parsed.a);
  }
  if (l >= 0.8 && s <= 0.25) {
    return formatHexWithAlpha(theme.surfaceVariant, parsed.a);
  }
  if (l >= 0.55 && s <= 0.25) {
    return formatHexWithAlpha(theme.surfaceElevated, parsed.a);
  }
  if (l >= 0.55 && s > 0.25 && (l >= 0.65 || s <= 0.65)) {
    const nextS = Math.min(s, 0.48);
    const nextL = 0.14 + Math.max(0, 1 - l) * 0.22;
    const rgb = hslToRgb(h, nextS, nextL);
    return formatRgba(rgb.r, rgb.g, rgb.b, parsed.a);
  }

  return null;
}

/**
 * Lifts low-contrast dark email text for dark surfaces while keeping dark text
 * intact when rendered inside an un-remapped bright container (such as a yellow button).
 */
export function transformTextForDark(
  colorStr: string,
  bgColorStr: string | null,
  theme: ThemeTokens
): string | null {
  const fg = parseCssColor(colorStr);
  if (!fg || fg.a < 0.08) return null;

  const parsedBg = bgColorStr ? parseCssColor(bgColorStr) : null;
  if (parsedBg && parsedBg.a >= 0.5) {
    const bgLum = relativeLuminance(parsedBg.r, parsedBg.g, parsedBg.b);
    if (bgLum >= 0.45 && contrastRatio(fg, parsedBg) >= 4.5) {
      return null;
    }
  }

  const surfaceFallback = parseCssColor(theme.surface) ?? {
    r: 26,
    g: 28,
    b: 34,
    a: 1,
  };
  const targetBg =
    parsedBg &&
    parsedBg.a >= 0.5 &&
    relativeLuminance(parsedBg.r, parsedBg.g, parsedBg.b) < 0.45
      ? parsedBg
      : surfaceFallback;

  const { h, s, l } = rgbToHsl(fg.r, fg.g, fg.b);
  if (contrastRatio(fg, targetBg) >= 4.5 && l >= 0.55) {
    return null;
  }

  if (s <= 0.18) {
    const mapped = l < 0.28 ? theme.textPrimary : theme.textSecondary;
    return formatHexWithAlpha(mapped, fg.a);
  }

  const targetS = Math.max(s, 0.5);
  let targetL = 0.72;
  let candidate = hslToRgb(h, targetS, targetL);
  while (
    targetL < 0.92 &&
    contrastRatio({ ...candidate, a: 1 }, targetBg) < 4.5
  ) {
    targetL = Math.min(0.92, targetL + 0.05);
    candidate = hslToRgb(h, targetS, targetL);
  }
  return formatRgba(candidate.r, candidate.g, candidate.b, fg.a);
}

/** Softens harsh light neutral and pastel borders for dark surfaces. */
export function transformBorderForDark(
  colorStr: string,
  theme: ThemeTokens
): string | null {
  const parsed = parseCssColor(colorStr);
  if (!parsed || parsed.a < 0.08) return null;

  const { h, s, l } = rgbToHsl(parsed.r, parsed.g, parsed.b);
  if (l >= 0.68 && s <= 0.22) {
    return formatHexWithAlpha(theme.border, parsed.a);
  }
  if (l >= 0.62 && s > 0.22) {
    const rgb = hslToRgb(h, Math.min(s, 0.55), 0.34);
    return formatRgba(rgb.r, rgb.g, rgb.b, parsed.a);
  }
  return null;
}

/** Splits CSS declarations while ignoring semicolons inside quotes or parentheses. */
function splitCssDeclarations(declText: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;

  for (let i = 0; i < declText.length; i++) {
    const ch = declText[i];
    if (quote) {
      current += ch;
      if (ch === quote && declText[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
      current += ch;
      continue;
    }
    if (ch === ';' && parenDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function stripImportant(val: string): { cleanVal: string; important: string } {
  const match = val.match(/^(.*?)\s*(!important)\s*$/i);
  if (!match) return { cleanVal: val.trim(), important: '' };
  return { cleanVal: match[1].trim(), important: ' !important' };
}

function transformShorthandBorderValue(
  cleanVal: string,
  theme: ThemeTokens
): string | null {
  const colorMatch = cleanVal.match(
    /(#[0-9a-f]{3,8}|(?:rgba?|hsla?)\([^)]+\)|[a-z]{3,20})\s*$/i
  );
  if (!colorMatch) return null;
  const colorToken = colorMatch[1];
  const mapped = transformBorderForDark(colorToken, theme);
  if (!mapped) return null;
  return (
    cleanVal.slice(0, colorMatch.index) +
    mapped +
    cleanVal.slice((colorMatch.index ?? 0) + colorToken.length)
  );
}

function transformStyleDeclarations(
  declText: string,
  theme: ThemeTokens,
  fallbackBg: string | null = null
): string {
  const rawDecls = splitCssDeclarations(declText);
  if (rawDecls.length === 0) return declText;

  const parsed = rawDecls.map((entry) => {
    const colonIdx = entry.indexOf(':');
    if (colonIdx <= 0) {
      return { raw: entry, prop: '', val: '' };
    }
    return {
      raw: entry,
      prop: entry.slice(0, colonIdx).trim().toLowerCase(),
      val: entry.slice(colonIdx + 1).trim(),
    };
  });

  // Pass A: remap background colors first so Pass B knows effective background contrast
  let effectiveBg: string | null = fallbackBg;
  const rewritten = parsed.map((item) => {
    if (item.prop === 'background-color' || item.prop === 'background') {
      const { cleanVal, important } = stripImportant(item.val);
      if (parseCssColor(cleanVal)) {
        const mapped = transformBackgroundForDark(cleanVal, theme);
        effectiveBg = mapped ?? cleanVal;
        if (mapped) {
          return { ...item, val: `${mapped}${important}` };
        }
      }
    }
    return item;
  });

  // Pass B: remap foreground text & border colors
  const finalDecls = rewritten.map((item) => {
    if (!item.prop) return item.raw;
    const { cleanVal, important } = stripImportant(item.val);

    if (item.prop === 'color') {
      const mapped = transformTextForDark(cleanVal, effectiveBg, theme);
      if (mapped) return `${item.prop}: ${mapped}${important}`;
    } else if (
      item.prop === 'border-color' ||
      item.prop === 'border-top-color' ||
      item.prop === 'border-right-color' ||
      item.prop === 'border-bottom-color' ||
      item.prop === 'border-left-color'
    ) {
      const mapped = transformBorderForDark(cleanVal, theme);
      if (mapped) return `${item.prop}: ${mapped}${important}`;
    } else if (
      item.prop === 'border' ||
      item.prop === 'border-top' ||
      item.prop === 'border-right' ||
      item.prop === 'border-bottom' ||
      item.prop === 'border-left'
    ) {
      const mappedBorder = transformShorthandBorderValue(cleanVal, theme);
      if (mappedBorder) return `${item.prop}: ${mappedBorder}${important}`;
    }
    return `${item.prop}: ${item.val}`;
  });

  return finalDecls.join('; ');
}

function findMatchingBrace(css: string, openBraceIdx: number): number {
  let depth = 0;
  let quote: '"' | "'" | null = null;
  for (let i = openBraceIdx; i < css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === quote && css[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const endComment = css.indexOf('*/', i + 2);
      i = endComment === -1 ? css.length : endComment + 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function adaptCssStylesheet(css: string, theme: ThemeTokens): string {
  let out = '';
  let cursor = 0;

  while (cursor < css.length) {
    const openIdx = css.indexOf('{', cursor);
    if (openIdx === -1) {
      out += css.slice(cursor);
      break;
    }
    const closeIdx = findMatchingBrace(css, openIdx);
    if (closeIdx === -1) {
      out += css.slice(cursor);
      break;
    }

    const selectorHeader = css.slice(cursor, openIdx);
    const body = css.slice(openIdx + 1, closeIdx);

    if (
      /@media[^{]*prefers-color-scheme\s*:\s*dark/i.test(selectorHeader)
    ) {
      // Respect native dark-mode stylesheets unchanged
      out += `${selectorHeader}{${body}}`;
    } else if (/^\s*@/i.test(selectorHeader) && body.includes('{')) {
      // Recurse into non-dark @media / @supports blocks
      out += `${selectorHeader}{${adaptCssStylesheet(body, theme)}}`;
    } else {
      out += `${selectorHeader}{${transformStyleDeclarations(body, theme)}}`;
    }

    cursor = closeIdx + 1;
  }

  return out;
}

/**
 * Strips untrusted scripts from email HTML and statically adapts inline styles,
 * legacy HTML color attributes, and `<style>` blocks to the active theme.
 */
export function adaptEmailHtmlForTheme(
  rawHtml: string,
  theme: ThemeTokens,
  adaptToTheme = true
): string {
  const safeHtml = rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  if (!theme.isDark || !adaptToTheme) {
    return safeHtml;
  }

  // 1. Rewrite <style> blocks
  let adapted = safeHtml.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, openTag: string, cssBody: string, closeTag: string) =>
      `${openTag}${adaptCssStylesheet(cssBody, theme)}${closeTag}`
  );

  // 2. Rewrite legacy bgcolor="..." attributes
  adapted = adapted.replace(
    /\bbgcolor\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, q1: string | undefined, q2: string | undefined, q3: string | undefined) => {
      const val = q1 ?? q2 ?? q3 ?? '';
      const mapped = transformBackgroundForDark(val, theme);
      return mapped ? `bgcolor="${mapped}"` : full;
    }
  );

  // 3. Rewrite legacy <font ... color="..."> attributes
  adapted = adapted.replace(
    /(<font\b[^>]*?\bcolor\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (
      full,
      prefix: string,
      q1: string | undefined,
      q2: string | undefined,
      q3: string | undefined
    ) => {
      const val = q1 ?? q2 ?? q3 ?? '';
      const mapped = transformTextForDark(val, null, theme);
      return mapped ? `${prefix}"${mapped}"` : full;
    }
  );

  // 4. Rewrite inline style="..." attributes
  adapted = adapted.replace(
    /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_full, d1: string | undefined, d2: string | undefined) => {
      const rawStyle = d1 ?? d2 ?? '';
      const quoteChar = d1 !== undefined ? '"' : "'";
      const nextStyle = transformStyleDeclarations(rawStyle, theme);
      return `style=${quoteChar}${nextStyle}${quoteChar}`;
    }
  );

  return adapted;
}

/**
 * Generates the runtime DOM contrast-tuning and resize script injected into WebView.
 * Executes safely via WebView's injectedJavaScript bridge even under strict email CSP.
 */
export function buildEmailWebViewInjectedScript(
  theme: ThemeTokens,
  adaptToTheme: boolean
): string {
  const applyDarkDomPass = theme.isDark && adaptToTheme;
  const serializedTokens = JSON.stringify({
    surface: theme.surface,
    surfaceVariant: theme.surfaceVariant,
    surfaceElevated: theme.surfaceElevated,
    textPrimary: theme.textPrimary,
    textSecondary: theme.textSecondary,
    border: theme.border,
  });

  return `(function(){
  try {
    ${
      applyDarkDomPass
        ? `
    var TOKENS = ${serializedTokens};
    var SKIP_TAGS = { IMG:1, SVG:1, VIDEO:1, CANVAS:1, PICTURE:1, SOURCE:1, STYLE:1, SCRIPT:1, HEAD:1, META:1, LINK:1 };

    function parseRgb(str) {
      if (!str) return null;
      var m = str.match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)(?:[,\\/\\s]+(\\d*(?:\\.\\d+)?))?/i);
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    }

    function rgbToHsl(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      var max = Math.max(r, g, b), min = Math.min(r, g, b);
      var l = (max + min) / 2, h = 0, s = 0;
      if (max !== min) {
        var d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
      }
      return { h: h, s: s, l: l };
    }

    function hslToCss(h, s, l, a) {
      function h2r(p, q, t) {
        if (t < 0) t += 1; if (t > 1) t -= 1;
        if (t < 1/6) return p + (q - p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
        return p;
      }
      var r, g, b;
      if (s === 0) { r = g = b = l; }
      else {
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        var p = 2 * l - q;
        var hn = (((h % 360) + 360) % 360) / 360;
        r = h2r(p, q, hn + 1/3);
        g = h2r(p, q, hn);
        b = h2r(p, q, hn - 1/3);
      }
      return a < 0.99
        ? 'rgba(' + Math.round(r*255) + ',' + Math.round(g*255) + ',' + Math.round(b*255) + ',' + (Math.round(a*100)/100) + ')'
        : 'rgb(' + Math.round(r*255) + ',' + Math.round(g*255) + ',' + Math.round(b*255) + ')';
    }

    function lum(c) {
      function lin(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
      return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    }

    function ratio(a, b) {
      var l1 = lum(a), l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function findEffectiveBg(el) {
      var cur = el;
      while (cur && cur.nodeType === 1) {
        var bg = parseRgb(window.getComputedStyle(cur).backgroundColor);
        if (bg && bg.a >= 0.5) return bg;
        cur = cur.parentElement;
      }
      return { r: 26, g: 28, b: 34, a: 1 };
    }

    var nodes = document.querySelectorAll('*');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (SKIP_TAGS[el.tagName]) continue;
      var st = window.getComputedStyle(el);
      var bg = parseRgb(st.backgroundColor);
      if (bg && bg.a >= 0.08) {
        var bHsl = rgbToHsl(bg.r, bg.g, bg.b);
        if (bHsl.l >= 0.965 && bHsl.s <= 0.25) {
          el.style.setProperty('background-color', TOKENS.surface, 'important');
        } else if (bHsl.l >= 0.80 && bHsl.s <= 0.25) {
          el.style.setProperty('background-color', TOKENS.surfaceVariant, 'important');
        } else if (bHsl.l >= 0.55 && bHsl.s <= 0.25) {
          el.style.setProperty('background-color', TOKENS.surfaceElevated, 'important');
        } else if (bHsl.l >= 0.55 && bHsl.s > 0.25 && (bHsl.l >= 0.65 || bHsl.s <= 0.65)) {
          el.style.setProperty('background-color', hslToCss(bHsl.h, Math.min(bHsl.s, 0.48), 0.14 + Math.max(0, 1 - bHsl.l) * 0.22, bg.a), 'important');
        }
      }
    }

    for (var j = 0; j < nodes.length; j++) {
      var el2 = nodes[j];
      if (SKIP_TAGS[el2.tagName]) continue;
      var st2 = window.getComputedStyle(el2);
      var effBg = findEffectiveBg(el2);
      var effLum = lum(effBg);
      var fg = parseRgb(st2.color);
      if (fg && fg.a >= 0.08) {
        var fHsl = rgbToHsl(fg.r, fg.g, fg.b);
        if (effLum < 0.45 && (ratio(fg, effBg) < 4.5 || fHsl.l < 0.50)) {
          if (fHsl.s <= 0.18) {
            el2.style.setProperty('color', fHsl.l < 0.28 ? TOKENS.textPrimary : TOKENS.textSecondary, 'important');
          } else {
            var nextS = Math.max(fHsl.s, 0.50);
            var nextL = 0.72;
            var cand = parseRgb(hslToCss(fHsl.h, nextS, nextL, 1));
            while (nextL < 0.92 && cand && ratio(cand, effBg) < 4.5) {
              nextL = Math.min(0.92, nextL + 0.05);
              cand = parseRgb(hslToCss(fHsl.h, nextS, nextL, 1));
            }
            el2.style.setProperty('color', hslToCss(fHsl.h, nextS, nextL, fg.a), 'important');
          }
        }
      }

      var sides = ['Top', 'Right', 'Bottom', 'Left'];
      for (var k = 0; k < sides.length; k++) {
        var bw = parseFloat(st2['border' + sides[k] + 'Width']);
        if (bw > 0) {
          var bc = parseRgb(st2['border' + sides[k] + 'Color']);
          if (bc && bc.a >= 0.08) {
            var bcHsl = rgbToHsl(bc.r, bc.g, bc.b);
            if (bcHsl.l >= 0.68 && bcHsl.s <= 0.22) {
              el2.style.setProperty('border-' + sides[k].toLowerCase() + '-color', TOKENS.border, 'important');
            } else if (bcHsl.l >= 0.62 && bcHsl.s > 0.22) {
              el2.style.setProperty('border-' + sides[k].toLowerCase() + '-color', hslToCss(bcHsl.h, Math.min(bcHsl.s, 0.55), 0.34, bc.a), 'important');
            }
          }
        }
      }
    }
    `
        : ''
    }

    var lastHeight = 0;
    function postHeight() {
      var h = Math.max(
        document.body ? document.body.scrollHeight : 0,
        document.documentElement ? document.documentElement.scrollHeight : 0
      );
      if (h > 0 && h !== lastHeight && window.ReactNativeWebView) {
        lastHeight = h;
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'height', height: h }));
      }
    }

    postHeight();
    setTimeout(postHeight, 60);
    setTimeout(postHeight, 250);
    setTimeout(postHeight, 600);

    if (typeof ResizeObserver !== 'undefined' && document.body) {
      new ResizeObserver(postHeight).observe(document.body);
    }

    var imgs = document.querySelectorAll('img');
    for (var m = 0; m < imgs.length; m++) {
      imgs[m].addEventListener('load', postHeight);
      imgs[m].addEventListener('error', postHeight);
    }
  } catch (err) {}
})();true;`;
}

/** Builds the themed HTML document rendered inside WebView (native) or iframe (web). */
export function buildEmailWebViewDocument(params: {
  bodyHtml: string;
  theme: ThemeTokens;
  blockRemoteImages: boolean;
  adaptToTheme: boolean;
}): string {
  const { bodyHtml, theme, blockRemoteImages, adaptToTheme } = params;
  const isAdaptedDark = theme.isDark && adaptToTheme;
  const bg = isAdaptedDark ? theme.surface : '#FFFFFF';
  const fg = isAdaptedDark ? theme.textPrimary : '#1F1F1F';
  const linkColor = isAdaptedDark ? theme.primary : '#0B57D0';
  const quoteBorder = isAdaptedDark ? theme.border : '#DADCE0';
  const quoteText = isAdaptedDark ? theme.textSecondary : '#5F6368';
  const codeBg = isAdaptedDark ? theme.surfaceVariant : '#F4F5F7';

  const cspMeta = blockRemoteImages
    ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`
    : '';
  const processedBody = adaptEmailHtmlForTheme(bodyHtml, theme, adaptToTheme);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=2"><meta name="color-scheme" content="${isAdaptedDark ? 'dark' : 'light'}">${cspMeta}<style>html,body{background:${bg};color:${fg};margin:0;padding:0;}body{font-family:-apple-system,BlinkMacSystemFont,Roboto,sans-serif;font-size:15px;line-height:1.5;padding:8px 4px;word-break:break-word;overflow-x:auto;}a{color:${linkColor};}blockquote{border-left:3px solid ${quoteBorder};margin:8px 0;padding-left:12px;color:${quoteText};}hr{border:none;border-top:1px solid ${quoteBorder};}img,video{max-width:100% !important;height:auto !important;}table{max-width:100% !important;}pre,code{white-space:pre-wrap;word-break:break-word;background:${codeBg};padding:2px 4px;border-radius:4px;}</style></head><body>${processedBody}</body></html>`;
}
