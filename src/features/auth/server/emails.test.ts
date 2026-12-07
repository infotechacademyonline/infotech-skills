/**
 * emails.test.ts
 * Tests for the three emails the auth flow sends.
 * Run by: `pnpm test` (node project).
 *
 * This file replaces magic-link-email.test.ts, which covered one email.
 * Three emails share one renderer now, and the interesting question
 * changed with them: not "does this one email look right" but "does every
 * email that carries a single-use credential satisfy the same rules".
 *
 * So the properties that must hold for ALL THREE are asserted in one
 * table-driven block, and only the wording that distinguishes them is
 * tested per email. That is the difference that matters: if a fourth email
 * is added next month, adding it to the table is one line, and forgetting
 * to is a failure rather than a gap.
 *
 * The rules, and why each one is here rather than left to review:
 *
 *   - the link is in BOTH parts. Some corporate mail gateways strip HTML
 *     entirely, and a link that only exists inside an <a> is then
 *     invisible to the recipient
 *   - the URL is shown in full as readable text, not hidden behind "click
 *     here", which is the shape of every phishing email ever sent
 *   - it says how long the link lasts, so nobody blames us for an expiry
 *     they were never told about
 *   - it tells somebody who did not ask for it what is going on. All three
 *     of these emails can be triggered by typing a stranger's address into
 *     a form, so they reach people who did not ask by design
 *   - the URL is escaped before it goes into an href, and NOT escaped in
 *     the plain-text part
 *
 * The senders are tested against a mocked mailer. The point is not that
 * nodemailer works — it is that the right address gets the right message,
 * and that a failure to send reaches the caller instead of being
 * swallowed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Mocked before the import below, because vi.mock is hoisted above it.
 * Without this the module under test pulls in the real mailer, which
 * imports the validated environment and fails in a run with no SMTP
 * configuration.
 */
const sendEmail = vi.fn();
vi.mock('@/lib/mailer', () => ({ sendEmail }));

const {
  composeMagicLinkEmail,
  composeResetPasswordEmail,
  composeVerificationEmail,
  sendMagicLinkEmail,
  sendResetPasswordEmail,
  sendVerificationEmail,
} = await import('./emails');

/*
 * A realistic URL, with a query string containing an ampersand. The `&` is
 * the whole reason this is not just 'http://example.test/x': it is what
 * makes the escaping rules below observable.
 */
const URL_IN_EMAIL =
  'http://localhost:3000/api/auth/magic-link/verify?token=abc123&callbackURL=%2Faccount';

const EMAILS = [
  {
    name: 'magic link',
    compose: composeMagicLinkEmail,
    send: sendMagicLinkEmail,
    subject: 'Sign in to Infotech Skills',
    expiry: '15 minutes',
  },
  {
    name: 'verification',
    compose: composeVerificationEmail,
    send: sendVerificationEmail,
    subject: 'Confirm your email address',
    expiry: '1 hour',
  },
  {
    name: 'password reset',
    compose: composeResetPasswordEmail,
    send: sendResetPasswordEmail,
    subject: 'Reset your Infotech Skills password',
    expiry: '1 hour',
  },
] as const;

describe.each(EMAILS)('$name email', ({ compose, subject, expiry }) => {
  it('has the expected subject', () => {
    expect(compose({ url: URL_IN_EMAIL }).subject).toBe(subject);
  });

  it('puts the link in the plain-text part', () => {
    expect(compose({ url: URL_IN_EMAIL }).text).toContain(URL_IN_EMAIL);
  });

  it('puts the link in the HTML part, as both a link and readable text', () => {
    const { html } = compose({ url: URL_IN_EMAIL });
    expect(html).toBeDefined();

    /*
     * `&` becomes `&amp;`, which is correct and surprising the first time
     * you see it. An ampersand inside an HTML attribute starts a character
     * reference, so a raw `&callbackURL=` is invalid markup that some
     * parsers mangle; `&amp;` is the escaped spelling, and the browser
     * hands the original `&` back when it follows the link.
     *
     * The original version of this assertion used the raw URL and failed.
     * The code was right and the assertion was wrong — the reason is left
     * here because the instinct on seeing &amp; in a URL is to "fix" it.
     */
    const escaped = URL_IN_EMAIL.replaceAll('&', '&amp;');
    expect(html).toContain(`href="${escaped}"`);

    // Twice: once as the href, once shown in full so the destination is
    // visible before clicking.
    const occurrences = (html?.split(escaped).length ?? 0) - 1;
    expect(occurrences).toBe(2);
  });

  it('says how long the link lasts, in both parts', () => {
    const { text, html } = compose({ url: URL_IN_EMAIL });
    expect(text).toContain(expiry);
    expect(html).toContain(expiry);
  });

  it('tells someone who did not ask for it that they can ignore it', () => {
    const { text, html } = compose({ url: URL_IN_EMAIL });
    expect(text).toContain('you can ignore this email');
    expect(html).toContain('you can ignore this email');
  });

  it('escapes the URL before putting it in an href', () => {
    const hostile =
      'http://localhost:3000/verify?token=x"><script>alert(1)</script>';
    const { html } = compose({ url: hostile });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    // The quote that would otherwise have closed the href attribute early.
    expect(html).toContain('&quot;');
  });

  it('leaves the plain-text part unescaped, because it is not markup', () => {
    /*
     * Worth pinning down: escaping the text part would put a literal
     * `&amp;` into a URL somebody copies and pastes, and break it.
     */
    const { text } = compose({ url: URL_IN_EMAIL });
    expect(text).toContain('&callbackURL=');
    expect(text).not.toContain('&amp;');
  });
});

describe('the sentences that differ between the three', () => {
  /*
   * The shared rules above would pass if all three emails were identical,
   * so these pin down the reassurance each one has to give. They are not
   * interchangeable: "your password has not changed" in a sign-in email
   * would be nonsense, and its absence from a reset email is what turns a
   * routine message into a frightening one.
   */
  it('the magic-link email says nobody can get in without the link', () => {
    const { text } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('did not ask to sign in');
    expect(text).toContain('without this link');
  });

  it('the verification email says the account is unusable until confirmed', () => {
    /*
     * The important one. Password sign-up lets anybody type anybody's
     * address, so this email is the first thing the real owner of a
     * misused address sees — and until they click it, the account cannot
     * be signed into at all.
     */
    const { text } = composeVerificationEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('did not create an account');
    expect(text).toContain('cannot be used until this address is confirmed');
  });

  it('the reset email says the password has not changed yet', () => {
    const { text } = composeResetPasswordEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('did not ask to reset it');
    expect(text).toContain('Your password has not changed');
  });
});

describe.each(EMAILS)('send the $name email', ({ send, subject }) => {
  beforeEach(() => {
    sendEmail.mockReset();
  });

  it('sends the composed message to the address that asked for it', async () => {
    await send({ email: 'ada@example.test', url: URL_IN_EMAIL });

    expect(sendEmail).toHaveBeenCalledTimes(1);

    const sent = sendEmail.mock.calls[0]?.[0];
    expect(sent.to).toBe('ada@example.test');
    expect(sent.subject).toBe(subject);
    expect(sent.text).toContain(URL_IN_EMAIL);
  });

  it('lets a send failure through to the caller', async () => {
    /*
     * Deliberately NOT swallowed. A link that was never sent has to
     * surface as an error on the form the person is looking at, otherwise
     * they sit waiting for an email that is not coming.
     */
    sendEmail.mockRejectedValueOnce(new Error('SMTP refused the message'));

    await expect(
      send({ email: 'ada@example.test', url: URL_IN_EMAIL }),
    ).rejects.toThrow('SMTP refused');
  });
});
