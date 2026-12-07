/**
 * urls.test.ts
 * Tests for the sign-in redirect helpers.
 * Run by: `pnpm test` (node project).
 *
 * Most of this file is one function and one class of bug: the open
 * redirect. The cases below are not invented, they are the standard bypass
 * list — the things that look like a local path to a careless check and
 * like another website to a browser. Each one is written out separately,
 * with the reason, because the next person to touch isSafeReturnPath needs
 * to see what each rule is for before deciding it is unnecessary.
 */
import { describe, expect, it } from 'vitest';
import { isSafeReturnPath, signInPath } from './urls';

describe('signInPath', () => {
  it('is the bare path when there is nowhere to go back to', () => {
    expect(signInPath()).toBe('/sign-in');
    expect(signInPath(undefined)).toBe('/sign-in');
  });

  it('carries a destination as a query parameter', () => {
    expect(signInPath('/account')).toBe('/sign-in?returnTo=%2Faccount');
  });

  it('encodes a destination that has a query string of its own', () => {
    /*
     * Without encoding, `/shop?track=cloud` would end the returnTo
     * parameter at the `?` and add `track=cloud` as a parameter of the
     * sign-in page instead. The shopper would be sent to /shop with their
     * filter silently dropped.
     */
    expect(signInPath('/shop?track=cloud-devops&page=2')).toBe(
      '/sign-in?returnTo=%2Fshop%3Ftrack%3Dcloud-devops%26page%3D2',
    );
  });
});

describe('isSafeReturnPath', () => {
  it.each([
    ['the account page', '/account'],
    ['a path with a query string', '/shop?track=cloud-devops'],
    ['a nested path', '/workbooks/cloud-security-essentials'],
    ['the root', '/'],
  ])('accepts %s', (_label, value) => {
    expect(isSafeReturnPath(value)).toBe(true);
  });

  it('rejects an absolute URL to another site', () => {
    expect(isSafeReturnPath('https://evil.example/login')).toBe(false);
    expect(isSafeReturnPath('http://evil.example')).toBe(false);
  });

  it('rejects a protocol-relative URL', () => {
    /*
     * THE case this function exists for. `//evil.example` passes
     * `startsWith('/')`, and a browser follows it to https://evil.example.
     * A phishing link that genuinely starts with infotechskills.com and
     * lands on someone else's login page is worth paying for.
     */
    expect(isSafeReturnPath('//evil.example')).toBe(false);
    expect(isSafeReturnPath('//evil.example/account')).toBe(false);
  });

  it('rejects a backslash disguise', () => {
    // Several browsers normalise `\` to `/` in a URL, so this is the
    // protocol-relative attack wearing a hat.
    expect(isSafeReturnPath('/\\evil.example')).toBe(false);
  });

  it('rejects anything that does not start with a slash', () => {
    expect(isSafeReturnPath('account')).toBe(false);
    expect(isSafeReturnPath('')).toBe(false);
    expect(isSafeReturnPath('javascript:alert(1)')).toBe(false);
  });

  it('rejects a value that is not a string', () => {
    /*
     * A repeated query parameter — ?returnTo=/a&returnTo=/b — arrives as
     * an array. Rejecting every non-string handles it without a branch of
     * its own, and the first element of that array is attacker-chosen
     * anyway.
     */
    expect(isSafeReturnPath(['/account', '//evil.example'])).toBe(false);
    expect(isSafeReturnPath(undefined)).toBe(false);
    expect(isSafeReturnPath(null)).toBe(false);
    expect(isSafeReturnPath(42)).toBe(false);
  });
});
