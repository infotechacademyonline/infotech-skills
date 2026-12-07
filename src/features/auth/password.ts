/**
 * password.ts
 * The one place the minimum password length is written down.
 * Called by: server/auth.ts (to enforce it), the sign-up and reset forms
 * (to say it out loud before someone types).
 *
 * This file exists because of a specific failure mode. The rule has to be
 * enforced on the server — that is the only place enforcement means
 * anything — but it also has to be SHOWN in the browser, because a form
 * that rejects a password without having said what it wants is a form
 * people abandon. Two copies of "12" in two files is two copies that drift
 * the day one of them changes.
 *
 * So the constant lives here, in a module with no `server-only` marker and
 * no imports, which makes it safe for both halves to read. Nothing secret
 * is leaked by telling the browser how long a password must be; the rule is
 * announced in the UI anyway.
 *
 * Why 12 and not 8: NIST SP 800-63B dropped composition rules (one capital,
 * one digit, one symbol) because they push people towards predictable
 * substitutions — P@ssw0rd1 satisfies every one of them and is on every
 * breach list. What actually helps is length plus a breach check, which is
 * why this number is paired with the haveIBeenPwned plugin rather than a
 * regex.
 */

export const MIN_PASSWORD_LENGTH = 12;

/** The sentence shown under a "choose a password" field. */
export const PASSWORD_HINT = `At least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words is easier to remember and harder to guess than a short password with symbols in it.`;
