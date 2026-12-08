/**
 * device.ts
 * Turns a user-agent string into something a person recognises.
 * Called by: the active-sessions list on the account page.
 *
 * Why this is deliberately small
 * ------------------------------
 * Full user-agent parsing is a losing game - the libraries that do it
 * properly carry thousands of regexes and still need updating. This needs
 * to answer one question: "do I recognise this as me?" For that, "Chrome
 * on Windows" is enough, and "Unknown device" is an honest answer rather
 * than a failure.
 *
 * The ordering traps, which are the whole difficulty
 * --------------------------------------------------
 * User-agent strings are a thirty-year pile of browsers claiming to be
 * other browsers so that old sites would serve them the good page:
 *
 *   - Edge contains "Chrome" AND "Safari".
 *   - Opera contains "Chrome" AND "Safari".
 *   - Samsung Internet contains "Chrome" AND "Safari".
 *   - Chrome contains "Safari".
 *   - Nearly everything still contains "Mozilla/5.0".
 *
 * So the checks run most-specific first, and Safari is only Safari once
 * everything that impersonates it has been ruled out. Reordering this
 * list silently relabels real people's devices, which is why the test
 * file pins each one with a genuine UA string.
 *
 * iPadOS note: since iOS 13 an iPad reports itself as "Macintosh". There
 * is no reliable way to tell an iPad from a Mac by user agent alone, so
 * this says "Mac" for both rather than guessing wrong half the time.
 */

/** Checked in order; the first match wins. */
const BROWSERS: readonly (readonly [marker: string, name: string])[] = [
  ['Edg/', 'Edge'],
  ['EdgiOS/', 'Edge'],
  ['OPR/', 'Opera'],
  ['Opera', 'Opera'],
  ['SamsungBrowser', 'Samsung Internet'],
  ['CriOS/', 'Chrome'],
  ['FxiOS/', 'Firefox'],
  ['Firefox/', 'Firefox'],
  ['Chromium/', 'Chromium'],
  ['Chrome/', 'Chrome'],
  /* Last: everything above also contains "Safari". */
  ['Safari/', 'Safari'],
];

/** Also order-sensitive: "Android" strings also contain "Linux". */
const PLATFORMS: readonly (readonly [marker: string, name: string])[] = [
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Android', 'Android'],
  ['Windows NT', 'Windows'],
  ['Mac OS X', 'Mac'],
  ['Macintosh', 'Mac'],
  ['CrOS', 'ChromeOS'],
  ['Linux', 'Linux'],
];

function findFirst(
  haystack: string,
  table: readonly (readonly [string, string])[],
): string | undefined {
  for (const [marker, name] of table) {
    if (haystack.includes(marker)) return name;
  }
  return undefined;
}

/**
 * A short human description of a device, e.g. "Chrome on Windows".
 *
 * Returns "Unknown device" for anything unrecognised, empty, or missing.
 * A session row can legitimately have no user agent - the column is
 * nullable because a request can arrive without the header - and this is
 * shown to the account's owner, who is better served by an honest blank
 * than by a confident guess.
 */
export function describeDevice(userAgent: string | null | undefined): string {
  if (typeof userAgent !== 'string') return 'Unknown device';

  const ua = userAgent.trim();
  if (ua === '') return 'Unknown device';

  const browser = findFirst(ua, BROWSERS);
  const platform = findFirst(ua, PLATFORMS);

  if (browser && platform) return `${browser} on ${platform}`;
  if (browser) return browser;
  if (platform) return platform;
  return 'Unknown device';
}
