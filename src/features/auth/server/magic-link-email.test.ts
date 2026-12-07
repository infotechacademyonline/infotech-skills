/**
 * magic-link-email.test.ts
 * Tests for the sign-in email.
 * Run by: `pnpm test` (node project).
 *
 * An email is easy to leave untested, because "it looked fine in Mailpit"
 * is true right up until the day someone edits the copy and drops the URL
 * out of the plain-text part. The things asserted here are the ones that
 * make the email WORK rather than the ones that make it read well:
 *
 *   - the link is in both parts, because a mail client shows one or other
 *   - it says how long the link lasts, so nobody blames us for an expiry
 *     they were not told about
 *   - it tells a person who did not request it what to do, which is the
 *     only defence against someone else typing your address into the form
 *   - the URL is escaped before it goes into an href
 *
 * `sendMagicLinkEmail` is tested against a mocked mailer. The point is not
 * that nodemailer works — it is that the right address gets the right
 * message, which is the bit this file is responsible for.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Mocked before the import below, because vi.mock is hoisted above it.
 * Without this the module under test would pull in the real mailer, which
 * imports the validated environment and would fail in a test run that has
 * no SMTP configuration.
 */
const sendEmail = vi.fn();
vi.mock('@/lib/mailer', () => ({ sendEmail }));

const { composeMagicLinkEmail, sendMagicLinkEmail } = await import(
  './magic-link-email'
);

const URL_IN_EMAIL =
  'http://localhost:3000/api/auth/magic-link/verify?token=abc123&callbackURL=%2Faccount';

describe('composeMagicLinkEmail', () => {
  it('names the site in the subject', () => {
    const { subject } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(subject).toBe('Sign in to Infotech Skills');
  });

  it('puts the link in the plain-text part', () => {
    /*
     * The part that is easiest to lose and hardest to notice: some
     * corporate mail gateways strip HTML entirely, and a sign-in link that
     * only exists inside an <a> tag is then invisible to the recipient.
     */
    const { text } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(text).toContain(URL_IN_EMAIL);
  });

  it('puts the link in the HTML part, as both a link and readable text', () => {
    const { html } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(html).toBeDefined();

    /*
     * `&` becomes `&amp;`, which is correct and surprising the first time
     * you see it. An ampersand inside an HTML attribute starts a character
     * reference, so a raw `&callbackURL=` is invalid markup that some
     * parsers mangle; `&amp;` is the escaped spelling and the browser
     * hands the original `&` back when it follows the link.
     *
     * This test originally asserted the raw URL and failed. The code was
     * right and the assertion was wrong — worth leaving the reason here,
     * because the instinct on seeing &amp; in a URL is to "fix" it.
     */
    const escaped = URL_IN_EMAIL.replaceAll('&', '&amp;');
    expect(html).toContain(`href="${escaped}"`);

    // Shown in full as well, so the destination is visible before clicking.
    // "Click here" is the shape of every phishing email ever sent.
    const occurrences = html?.split(escaped).length ?? 0;
    expect(occurrences - 1).toBe(2);
  });

  it('says how long the link lasts, in both parts', () => {
    const { text, html } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('15 minutes');
    expect(html).toContain('15 minutes');
  });

  it('says the link works once', () => {
    const { text } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('once');
  });

  it('tells someone who did not ask for it that they can ignore it', () => {
    /*
     * Anyone can type anyone's address into the sign-in form, so this
     * email reaches people who did not ask for it by design. Without this
     * sentence it reads as "someone is in your account".
     */
    const { text, html } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('did not ask to sign in');
    expect(html).toContain('did not ask to sign in');
  });

  it('escapes the URL before putting it in an href', () => {
    const hostile =
      'http://localhost:3000/verify?token=x"><script>alert(1)</script>';
    const { html } = composeMagicLinkEmail({ url: hostile });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    // The quote that would have closed the href attribute early.
    expect(html).toContain('&quot;');
  });

  it('leaves the plain-text part unescaped, because it is not markup', () => {
    /*
     * Worth pinning: escaping the text part would put `&amp;` in a URL
     * someone copies and pastes, and break it.
     */
    const { text } = composeMagicLinkEmail({ url: URL_IN_EMAIL });
    expect(text).toContain('&callbackURL=');
    expect(text).not.toContain('&amp;');
  });
});

describe('sendMagicLinkEmail', () => {
  beforeEach(() => {
    sendEmail.mockReset();
  });

  it('sends the composed message to the address that asked for it', async () => {
    await sendMagicLinkEmail({
      email: 'ada@example.test',
      url: URL_IN_EMAIL,
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);

    const sent = sendEmail.mock.calls[0]?.[0];
    expect(sent.to).toBe('ada@example.test');
    expect(sent.subject).toBe('Sign in to Infotech Skills');
    expect(sent.text).toContain(URL_IN_EMAIL);
  });

  it('lets a send failure through to the caller', async () => {
    /*
     * Deliberately NOT swallowed. A magic link that was never sent must
     * surface as an error on the form the person is looking at, otherwise
     * they wait for an email that is not coming.
     */
    sendEmail.mockRejectedValueOnce(new Error('SMTP refused the message'));

    await expect(
      sendMagicLinkEmail({ email: 'ada@example.test', url: URL_IN_EMAIL }),
    ).rejects.toThrow('SMTP refused');
  });
});
