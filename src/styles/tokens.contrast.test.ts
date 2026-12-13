/**
 * tokens.contrast.test.ts
 * The palette has to stay readable, not just look calm.
 *
 * Retuning colour is the kind of change that looks fine on the one
 * screen you happen to have open and fails on a screen you forgot.
 * Nothing in this project held the palette to a number before, so a
 * well-meant tweak could quietly push muted text under the threshold
 * and no test would notice.
 *
 * These are WCAG 2.1 contrast ratios, computed from tokens.css itself
 * rather than from numbers copied into the test - a copy would keep
 * passing after someone edited the stylesheet, which is the one
 * failure mode a test like this exists to prevent.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/styles/tokens.css', 'utf8');

/** Pull a raw `--isk-name: #rrggbb;` value out of the stylesheet. */
function raw(name: string): string {
  const match = css.match(
    new RegExp(`--isk-${name}:\\s*(#[0-9a-fA-F]{3,8})\\s*;`),
  );
  if (!match?.[1]) throw new Error(`--isk-${name} is not a plain hex token`);
  return match[1];
}

/**
 * Pull one side of a `light-dark(a, b)` token, following it to the raw
 * ramp when it points at another variable.
 */
function side(name: string, which: 0 | 1): string {
  /*
   * The inner value can itself be `var(--isk-...)`, so a lazy
   * `[^)]+` for the second argument stops at the WRONG bracket and
   * silently yields a string that is not a colour. Take everything up
   * to the declaration's semicolon and split on the top-level comma.
   */
  const match = css.match(
    new RegExp(`--isk-${name}:\\s*light-dark\\((.+)\\)\\s*;`),
  );
  if (!match?.[1]) throw new Error(`--isk-${name} is not a light-dark token`);

  let depth = 0;
  let comma = -1;
  for (let i = 0; i < match[1].length; i += 1) {
    const ch = match[1][i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      comma = i;
      break;
    }
  }
  if (comma === -1) throw new Error(`--isk-${name} has no second value`);

  const value = (
    which === 0 ? match[1].slice(0, comma) : match[1].slice(comma + 1)
  ).trim();

  const ref = value.match(/var\(--isk-([a-z0-9-]+)\)/);
  const resolved = ref?.[1] ? raw(ref[1]) : value;
  if (!/^#[0-9a-fA-F]{3,8}$/.test(resolved)) {
    throw new Error(`--isk-${name} side ${which} is not a colour: ${resolved}`);
  }
  return resolved;
}

function channel(pair: string): number {
  const c = Number.parseInt(pair, 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h.slice(0, 6);
  return (
    0.2126 * channel(full.slice(0, 2)) +
    0.7152 * channel(full.slice(2, 4)) +
    0.0722 * channel(full.slice(4, 6))
  );
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi as number) + 0.05) / ((lo as number) + 0.05);
}

/* 4.5:1 is the WCAG AA floor for body text; 3:1 for large text and for
   the edges of controls. Nothing here is decorative. */
const BODY = 4.5;
const LARGE = 3;

describe.each([
  ['light', 0 as const],
  ['dark', 1 as const],
])('%s mode text is readable', (_mode, which) => {
  const bg = side('bg', which);
  const raised = side('bg-raised', which);
  const sunken = side('bg-sunken', which);

  it('body text on the page', () => {
    expect(ratio(side('fg', which), bg)).toBeGreaterThanOrEqual(BODY);
  });

  it('body text on a card', () => {
    expect(ratio(side('fg', which), raised)).toBeGreaterThanOrEqual(BODY);
  });

  it('muted text on the page', () => {
    /* Muted is where a palette retune usually goes wrong: it is the
       step most tempting to lighten for the sake of calm. */
    expect(ratio(side('fg-muted', which), bg)).toBeGreaterThanOrEqual(BODY);
  });

  it('muted text on a sunken panel', () => {
    expect(ratio(side('fg-muted', which), sunken)).toBeGreaterThanOrEqual(BODY);
  });

  it('subtle text clears at least the large-text floor', () => {
    expect(ratio(side('fg-subtle', which), bg)).toBeGreaterThanOrEqual(LARGE);
  });

  it('accent text on the page', () => {
    expect(ratio(side('accent', which), bg)).toBeGreaterThanOrEqual(BODY);
  });

  it('text on a solid accent button', () => {
    expect(
      ratio(side('fg-on-accent', which), side('accent', which)),
    ).toBeGreaterThanOrEqual(BODY);
  });

  it('danger text, which people read when something is wrong', () => {
    expect(ratio(side('danger', which), bg)).toBeGreaterThanOrEqual(BODY);
  });
});

describe('the palette stays restrained', () => {
  it('declares no member purple', () => {
    /* Retired deliberately: a third hue doing one small job is what
       made the interface feel busy. If it comes back, it should come
       back on purpose. */
    expect(css).not.toMatch(/--isk-member:/);
  });

  it('keeps every track inside one hue family', () => {
    /*
     * Six unrelated hues in one grid is what the restraint brief was
     * reacting to. Hue is measured here rather than eyeballed, so the
     * next person to add a track cannot quietly reintroduce the
     * rainbow by picking whatever looked nice on its own.
     */
    const hues = [
      'cybersecurity',
      'cloud',
      'data',
      'programming',
      'networking',
      'career',
    ].map((track) => {
      const h = raw(`track-${track}-700`).replace('#', '');
      const [r, g, b] = [0, 2, 4].map(
        (i) => Number.parseInt(h.slice(i, i + 2), 16) / 255,
      ) as [number, number, number];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max === min) return 0;
      const d = max - min;
      const deg =
        max === r
          ? ((g - b) / d) % 6
          : max === g
            ? (b - r) / d + 2
            : (r - g) / d + 4;
      return (deg * 60 + 360) % 360;
    });

    const spread = Math.max(...hues) - Math.min(...hues);
    expect(
      spread,
      `tracks span ${Math.round(spread)} degrees of hue`,
    ).toBeLessThanOrEqual(30);
  });

  it('keeps the greys close to neutral', () => {
    /* The old greys were strongly blue. The test for "neutral enough"
       is the spread between the most and least intense channel: a
       large spread is a colour wearing a grey's name. */
    for (const name of ['paper-50', 'paper-100', 'line-200', 'ink-950']) {
      const h = raw(name).replace('#', '');
      const parts = [0, 2, 4].map((i) =>
        Number.parseInt(h.slice(i, i + 2), 16),
      );
      const spread = Math.max(...parts) - Math.min(...parts);
      expect(spread, `${name} is too strongly tinted`).toBeLessThanOrEqual(12);
    }
  });
});
