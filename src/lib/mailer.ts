/**
 * mailer.ts
 * Sends email. One transport, reused, configured from the environment.
 * Called by: src/features/auth/server/magic-link-email.ts today; order
 * receipts and update notices later (blueprint sections 11 and 15).
 *
 * Locally this talks to Mailpit, the `mail` service in docker-compose.yml.
 * Mailpit accepts every message and delivers none of them: it is an SMTP
 * server with an inbox at <http://localhost:8025>. That is exactly what you
 * want while building a sign-in flow, because the alternative is either
 * sending real email to real addresses from a laptop, or printing links to
 * the console and never testing the email itself.
 *
 * Nothing here knows what it is sending. A function that both composes a
 * magic-link email and opens an SMTP connection cannot be tested without a
 * mail server, so composing lives next to the feature that needs it and
 * this file only moves bytes.
 */
import 'server-only';
import { createTransport, type Transporter } from 'nodemailer';
import { env } from '@/lib/env';

/*
 * Hot reload re-evaluates modules, and each evaluation would build a new
 * transport with its own connection pool. Same leak as the database handle
 * in src/db/index.ts, same fix, same reason it costs nothing in production.
 */
const globalForMail = globalThis as unknown as {
  iskMailer?: Transporter;
};

/**
 * The shared transport.
 *
 * A function, not a top-level constant, so that importing this module does
 * not open a socket. Nothing connects until something actually sends.
 */
function transport(): Transporter {
  globalForMail.iskMailer ??= createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,

    /*
     * Implicit TLS on 465, STARTTLS on everything else. nodemailer applies
     * this rule itself, but writing it out means the one line somebody
     * reads when email breaks in production says what the connection is.
     */
    secure: env.SMTP_PORT === 465,

    /*
     * Mailpit wants no credentials and rejects an empty auth block, so the
     * key is omitted entirely rather than set to undefined values. A real
     * relay — Amazon SES, Resend's SMTP endpoint — requires them.
     */
    ...(env.SMTP_USER && env.SMTP_PASSWORD
      ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }
      : {}),

    /*
     * Keep the connection open between messages. Without this, a burst of
     * sign-ins opens one TCP and TLS handshake per email.
     */
    pool: true,
    maxConnections: 3,
  });

  return globalForMail.iskMailer;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  /** Plain text. Always present: some clients show nothing else. */
  text: string;
  /** HTML, optional. */
  html?: string;
}

/**
 * Send one email.
 *
 * Throws if the mail server refuses it. Callers decide what that means:
 * a failed magic link should surface to the person waiting for it, while a
 * failed "new version available" notice should not break a purchase.
 */
export async function sendEmail(message: OutgoingEmail): Promise<void> {
  await transport().sendMail({
    from: env.EMAIL_FROM,
    to: message.to,
    subject: message.subject,
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
  });
}

/** What a mail probe found, in terms safe to show a stranger. */
export interface MailerProbe {
  ok: boolean;
  /*
   * A short, fixed-vocabulary reason. Deliberately NOT the raw error
   * message: nodemailer puts the host, the port and sometimes the
   * username into that string, and this is reported by a public
   * endpoint. A code names the fault precisely enough to fix it while
   * telling a stranger nothing they could use.
   */
  reason?: string;
}

/**
 * How long to wait before calling the mail server unreachable.
 *
 * Short on purpose. This runs inside a request, and a mail server that
 * takes more than a few seconds to say hello is already broken from the
 * point of view of somebody waiting for a sign-in link.
 */
const PROBE_TIMEOUT_MS = 5000;

/**
 * Nodemailer's error codes, which are stable and safe to repeat, plus
 * what each one actually means when you are trying to fix it.
 *
 *   EAUTH        the credentials were refused
 *   ECONNECTION  could not open a connection at all
 *   ETIMEDOUT    opened, then nothing came back
 *   EDNS         the host name does not resolve
 *   ESOCKET      TLS failed, often port 465 vs 587 the wrong way round
 *
 * Anything outside this list is reported as 'unknown' rather than passed
 * through, because an unrecognised error is exactly the one whose text
 * might carry the host or the username.
 */
const SAFE_CODES = new Set([
  'EAUTH',
  'ECONNECTION',
  'ETIMEDOUT',
  'EDNS',
  'ESOCKET',
  'EENVELOPE',
  'EMESSAGE',
]);

/**
 * Ask the mail server whether it would accept us, without sending
 * anything.
 *
 * This is SMTP's own handshake - connect, greet, authenticate, stop. No
 * message is composed and nobody receives anything, so it is safe to run
 * from a diagnostic endpoint.
 *
 * Never throws. A probe that can fail is a probe that takes down
 * whatever called it, and the entire point of this function is to be
 * called by a health check that must keep answering.
 */
export async function verifyMailer(): Promise<MailerProbe> {
  try {
    await Promise.race([
      transport().verify(),
      new Promise<never>((_, reject) => {
        setTimeout(
          () =>
            reject(
              Object.assign(new Error('probe timed out'), {
                code: 'ETIMEDOUT',
              }),
            ),
          PROBE_TIMEOUT_MS,
        ).unref?.();
      }),
    ]);

    return { ok: true };
  } catch (error) {
    const code = (error as { code?: unknown }).code;

    /*
     * An SMTP reply code (535, 550, ...) is as safe as a nodemailer code
     * and often more precise - 535 says "your password is wrong"
     * outright. Taken only when it is a plain number, never the text
     * beside it.
     */
    const replyCode = (error as { responseCode?: unknown }).responseCode;

    const parts: string[] = [];

    if (typeof code === 'string' && SAFE_CODES.has(code)) {
      parts.push(code);
    }

    if (typeof replyCode === 'number' && Number.isFinite(replyCode)) {
      parts.push(String(replyCode));
    }

    return {
      ok: false,
      reason: parts.length > 0 ? parts.join(' ') : 'unknown',
    };
  }
}
