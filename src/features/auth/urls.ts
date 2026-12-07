/**
 * urls.ts
 * Where to send someone to sign in, and which places are safe to send them
 * afterwards. Pure string functions — no request, no session, no database.
 * Called by: server/session.ts, the sign-in page, and its own tests.
 *
 * These two functions started out inside session.ts and were moved here for
 * one reason: session.ts imports the auth instance, which opens a database
 * and reads the signing secret, so a test for "is `//evil.example` a safe
 * redirect?" could not run without a Postgres container. The answer to that
 * question does not depend on either. Code that is hard to test is usually
 * code that has been put next to something it does not need.
 */

/**
 * Where to send someone to sign in.
 *
 * `returnTo` rides along as a query parameter and is validated again on the
 * way back out by isSafeReturnPath — encoding it here is about getting it
 * through a URL intact, not about making it safe.
 */
export function signInPath(returnTo?: string): string {
  if (!returnTo) return '/sign-in';
  return `/sign-in?returnTo=${encodeURIComponent(returnTo)}`;
}

/**
 * Is this a path on our own site, safe to redirect to after signing in?
 *
 * Only a path is ever accepted, never a full URL. The rules are narrow on
 * purpose, and the second one is the whole reason this function exists:
 *
 *   /account         yes
 *   /shop?track=x    yes
 *   https://evil…    no — plainly a different site
 *   //evil.example   no — this is ALSO a different site. A URL beginning
 *                    with two slashes is protocol-relative: the browser
 *                    reads `//evil.example` as `https://evil.example` and
 *                    leaves. A naive `value.startsWith('/')` check waves it
 *                    straight through, which is the classic open-redirect
 *                    bug — and an open redirect on a sign-in page is worth
 *                    real money to a phisher, because the link they send
 *                    genuinely begins with our domain.
 *   /\evil.example   no — several browsers treat a backslash here as a
 *                    slash, so this is the same attack with a disguise.
 *
 * Anything that is not a string is rejected, which also handles a repeated
 * query parameter (`?returnTo=a&returnTo=b`) arriving as an array.
 */
export function isSafeReturnPath(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!value.startsWith('/')) return false;
  if (value.startsWith('//') || value.startsWith('/\\')) return false;
  return true;
}
