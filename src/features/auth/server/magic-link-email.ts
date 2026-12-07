/**
 * magic-link-email.ts
 * What the sign-in email says, and sending it.
 * Called by: src/features/auth/server/auth.ts (the magicLink plugin's
 * sendMagicLink hook).
 *
 * Two exports on purpose. `composeMagicLinkEmail` is a pure function from
 * a URL to a subject and a body, which means its tests need no mail server
 * and run in microseconds — and the things worth asserting about this email
 * are all in the text: that the link is in it exactly once, that it says how
 * long it lasts, and that it tells someone who did not ask for it what to
 * do. `sendMagicLinkEmail` is the three lines that put it on the wire.
 */
import 'server-only';
import { type OutgoingEmail, sendEmail } from '@/lib/mailer';

/** Kept in step with MAGIC_LINK_TTL_SECONDS in auth.ts, in human words. */
const EXPIRY_WORDING = '15 minutes';

/**
 * Escape the five characters that change the meaning of HTML.
 *
 * The URL here is built by Better Auth from our own base URL and a token it
 * generated, so there is nothing hostile in it today. It is escaped anyway,
 * because the part of it that is NOT ours is the callbackURL the browser
 * asked for — Better Auth checks that against its trusted origins, and this
 * is the second lock on a door we are putting in an email we send to people.
 * Interpolating a value straight into an href is the habit worth not having.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface MagicLinkEmailInput {
  /** Where the link goes. Built by Better Auth; contains the token. */
  url: string;
}

/**
 * The email's subject and body.
 *
 * Plain text and HTML, because a mail client shows one or the other and we
 * do not get to choose which. The plain-text part is not a fallback nobody
 * reads: some corporate mail gateways strip HTML, and a sign-in link that
 * only exists inside an <a> tag is then invisible.
 *
 * The URL is written out in full in both parts rather than hidden behind
 * "click here". A link whose destination you cannot see is the shape of
 * every phishing email, and we are asking people to trust this one.
 */
export function composeMagicLinkEmail({
  url,
}: MagicLinkEmailInput): Omit<OutgoingEmail, 'to'> {
  const text = [
    'Sign in to Infotech Skills',
    '',
    'Use this link to sign in:',
    url,
    '',
    `The link works once and expires in ${EXPIRY_WORDING}.`,
    '',
    'If you did not ask to sign in, you can ignore this email. Nobody can',
    'get into your account without this link.',
  ].join('\n');

  const safeUrl = escapeHtml(url);

  /*
   * Deliberately almost style-free. Mail clients support a decade-old
   * subset of CSS between them, so anything elaborate renders differently
   * in each one and some strip it entirely. Inline styles on a handful of
   * elements survive everywhere; a stylesheet does not.
   */
  const html = [
    '<div style="font-family: system-ui, sans-serif; font-size: 16px; line-height: 1.5; color: #0f172a;">',
    '<h1 style="font-size: 20px; margin: 0 0 16px;">Sign in to Infotech Skills</h1>',
    `<p style="margin: 0 0 16px;"><a href="${safeUrl}" style="color: #1d4ed8;">Sign in</a></p>`,
    `<p style="margin: 0 0 16px; color: #475569;">The link works once and expires in ${EXPIRY_WORDING}.</p>`,
    `<p style="margin: 0 0 16px; color: #475569; word-break: break-all; font-size: 13px;">${safeUrl}</p>`,
    '<p style="margin: 0; color: #475569; font-size: 13px;">If you did not ask to sign in, you can ignore this email.</p>',
    '</div>',
  ].join('');

  return {
    /*
     * No "Your" and no exclamation mark: this subject line has to be
     * recognisable in a notification, next to the phishing attempts that
     * imitate it.
     */
    subject: 'Sign in to Infotech Skills',
    text,
    html,
  };
}

/** Compose and send. */
export async function sendMagicLinkEmail({
  email,
  url,
}: MagicLinkEmailInput & { email: string }): Promise<void> {
  await sendEmail({ to: email, ...composeMagicLinkEmail({ url }) });
}
