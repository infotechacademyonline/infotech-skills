/**
 * device.test.ts
 * Pins the user-agent ordering, using real strings rather than invented ones.
 *
 * Every case below is a genuine user agent. That matters: the whole
 * difficulty of this function is that browsers impersonate each other,
 * and a made-up string like "Edge/120" would pass a test while failing on
 * every real Edge install, which sends "Edg/120" inside a UA that also
 * claims Chrome and Safari.
 */

import { describe, expect, it } from 'vitest';
import { describeDevice } from './device';

describe('describeDevice', () => {
  /*
   * The impersonation cases. Each of these contains the name of at least
   * one OTHER browser, and a naive `includes('Chrome')` check would
   * mislabel all four.
   */
  it.each([
    [
      'Edge on Windows (contains both Chrome and Safari)',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.2210.91',
      'Edge on Windows',
    ],
    [
      'Opera on Windows (contains both Chrome and Safari)',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36 OPR/105.0.0.0',
      'Opera on Windows',
    ],
    [
      'Samsung Internet on Android (contains Chrome and Safari)',
      'Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36',
      'Samsung Internet on Android',
    ],
    [
      'Chrome on Windows (contains Safari)',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Chrome on Windows',
    ],
  ])('reads %s correctly', (_label, ua, expected) => {
    expect(describeDevice(ua)).toBe(expected);
  });

  /* Safari is only Safari once the impersonators are ruled out. */
  it('recognises real Safari on a Mac', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
      ),
    ).toBe('Safari on Mac');
  });

  it('recognises Safari on an iPhone', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iPhone');
  });

  /*
   * Chrome on iOS is not Chrome at all - iOS forces every browser onto
   * WebKit - but it is what the person chose and installed, so it is what
   * they should see in the list.
   */
  it('recognises Chrome on iOS by its CriOS marker', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Chrome on iPhone');
  });

  it('recognises Firefox on Linux', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0',
      ),
    ).toBe('Firefox on Linux');
  });

  it('recognises Chrome on Android, not Linux', () => {
    /* Android user agents contain "Linux" too, and reporting "Linux" to
       somebody holding a phone would be useless. */
    expect(
      describeDevice(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome on Android');
  });

  describe('when it cannot tell', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['an empty string', ''],
      ['only whitespace', '   '],
      ['something unrecognisable', 'curl/8.4.0'],
      ['a non-string', 42 as unknown as string],
    ])('says "Unknown device" for %s', (_label, value) => {
      expect(describeDevice(value)).toBe('Unknown device');
    });
  });

  it('names the platform alone when the browser is unknown', () => {
    expect(describeDevice('SomeBot/1.0 (Windows NT 10.0)')).toBe('Windows');
  });

  it('names the browser alone when the platform is unknown', () => {
    expect(describeDevice('Firefox/121.0')).toBe('Firefox');
  });
});
