import { describe, expect, it } from 'vitest';
import {
  adaptEmailHtmlForTheme,
  buildEmailWebViewDocument,
  contrastRatio,
  parseCssColor,
  transformBackgroundForDark,
  transformBorderForDark,
  transformTextForDark,
} from '@/services/email/emailThemeStyler';
import { DARK_THEME, LIGHT_THEME } from '@/theme/colors';

describe('DarkReader-style email theme styler', () => {
  it('parses hex, rgb/rgba, hsl/hsla, and named CSS colors', () => {
    expect(parseCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseCssColor('#1A73E8')).toEqual({ r: 26, g: 115, b: 232, a: 1 });
    expect(parseCssColor('rgba(17, 19, 24, 0.5)')).toEqual({
      r: 17,
      g: 19,
      b: 24,
      a: 0.5,
    });
    expect(parseCssColor('hsl(240, 100%, 50%)')).toEqual({
      r: 0,
      g: 0,
      b: 255,
      a: 1,
    });
    expect(parseCssColor('whitesmoke')).toEqual({ r: 245, g: 245, b: 245, a: 1 });
  });

  it('remaps light neutral and pastel backgrounds while keeping dark headers and CTA buttons', () => {
    expect(transformBackgroundForDark('#ffffff', DARK_THEME)).toBe(DARK_THEME.surface);
    expect(transformBackgroundForDark('white', DARK_THEME)).toBe(DARK_THEME.surface);
    expect(transformBackgroundForDark('#f4f5f7', DARK_THEME)).toBe(
      DARK_THEME.surfaceVariant
    );

    const softBanner = transformBackgroundForDark('#E8F0FE', DARK_THEME);
    expect(softBanner).toBeTruthy();
    expect(softBanner).not.toBe('#E8F0FE');
    const parsedBanner = parseCssColor(softBanner!)!;
    const surfaceLum = parsedBanner.r + parsedBanner.g + parsedBanner.b;
    expect(surfaceLum).toBeLessThan(220);

    // Vivid CTA buttons & dark headers stay unchanged
    expect(transformBackgroundForDark('#1A73E8', DARK_THEME)).toBeNull();
    expect(transformBackgroundForDark('#111827', DARK_THEME)).toBeNull();
    expect(transformBackgroundForDark('transparent', DARK_THEME)).toBeNull();
  });

  it('lifts dark text for high contrast on dark surfaces while keeping dark text on un-remapped bright buttons', () => {
    const surfaceColor = parseCssColor(DARK_THEME.surface)!;

    const mappedBlack = transformTextForDark('#000000', null, DARK_THEME);
    expect(mappedBlack).toBe(DARK_THEME.textPrimary);

    const mappedGray = transformTextForDark('#555555', null, DARK_THEME);
    expect(mappedGray).toBe(DARK_THEME.textSecondary);

    const mappedBlue = transformTextForDark('#0000EE', null, DARK_THEME);
    expect(mappedBlue).toBeTruthy();
    const blueContrast = contrastRatio(parseCssColor(mappedBlue!)!, surfaceColor);
    expect(blueContrast).toBeGreaterThanOrEqual(4.5);

    // Keep dark text on bright un-remapped yellow button
    expect(transformTextForDark('#111111', '#FDE293', DARK_THEME)).toBeNull();

    // Soften harsh light gray borders
    expect(transformBorderForDark('#E0E0E0', DARK_THEME)).toBe(DARK_THEME.border);
  });

  it('strips untrusted scripts, rewrites inline/table/style colors, preserves @media dark CSS, and keeps img tags intact', () => {
    const sampleHtml = `
      <style>
        body { background-color: #ffffff; color: #222222; }
        .card { background: #f2f3f5; border: 1px solid #dddddd; }
        @media (prefers-color-scheme: dark) {
          .native-dark { background-color: #0b0d12; color: #fafafa; }
        }
      </style>
      <script>alert("xss")</script>
      <table bgcolor="#ffffff" style="background-color: #ffffff; border-color: #e5e7eb;">
        <tr>
          <td>
            <font color="#000000">Hello</font>
            <a href="https://example.com" style="background-color: #1A73E8; color: #ffffff;">Track Order</a>
            <img src="https://example.com/logo.png" alt="Logo" />
          </td>
        </tr>
      </table>
    `;

    const adapted = adaptEmailHtmlForTheme(sampleHtml, DARK_THEME, true);
    expect(adapted).not.toContain('<script>');
    expect(adapted).toContain(`bgcolor="${DARK_THEME.surface}"`);
    expect(adapted).toContain(`color="${DARK_THEME.textPrimary}"`);
    expect(adapted).toContain(`background-color: ${DARK_THEME.surface}`);
    expect(adapted).toContain(`background: ${DARK_THEME.surfaceVariant}`);
    expect(adapted).toContain(`border: 1px solid ${DARK_THEME.border}`);
    // Brand CTA button kept intact
    expect(adapted).toContain('background-color: #1A73E8');
    // Native prefers-color-scheme: dark rule kept intact
    expect(adapted).toContain('background-color: #0b0d12');
    // Images untouched
    expect(adapted).toContain('<img src="https://example.com/logo.png" alt="Logo" />');

    const lightDoc = buildEmailWebViewDocument({
      bodyHtml: sampleHtml,
      theme: LIGHT_THEME,
      blockRemoteImages: true,
      adaptToTheme: true,
    });
    expect(lightDoc).toContain('Content-Security-Policy');
    expect(lightDoc).toContain('<meta name="color-scheme" content="light">');

    const darkOriginalDoc = buildEmailWebViewDocument({
      bodyHtml: sampleHtml,
      theme: DARK_THEME,
      blockRemoteImages: false,
      adaptToTheme: false,
    });
    expect(darkOriginalDoc).not.toContain('Content-Security-Policy');
    expect(darkOriginalDoc).toContain('<meta name="color-scheme" content="light">');

    const darkAdaptedDoc = buildEmailWebViewDocument({
      bodyHtml: sampleHtml,
      theme: DARK_THEME,
      blockRemoteImages: false,
      adaptToTheme: true,
    });
    expect(darkAdaptedDoc).toContain('<meta name="color-scheme" content="dark">');
    expect(darkAdaptedDoc).toContain(`background:${DARK_THEME.surface}`);
  });
});
