/**
 * emails.ts
 * The three emails that let somebody into an account: a magic link, an
 * address confirmation, and a password reset.
 * Called by: src/features/auth/server/auth.ts, from the hooks Better Auth
 * calls when it needs one sent.
 *
 * Each one is a `compose…` function and a `send…` function. The composers
 * are pure — a URL in, a subject and body out — so the things worth
 * asserting about an email can be tested in microseconds without a mail
 * server. The senders are the line that puts it on the wire.
 *
 * This file replaced magic-link-email.ts when the second and third emails
 * arrived. The shared shape moved to src/lib/email-layout.ts at the same
 * time, which is the right moment for that move: one of something is an
 * instance, two is a coincidence, three is a pattern.
 *
 * All three subjects are deliberately flat — no "Your", no exclamation
 * mark. They have to be recognisable in a notification, next to the
 * phishing attempts that imitate them.
 */
import 'server-only';
import { renderActionEmail } from '@/lib/email-layout';
import { type OutgoingEmail, sendEmail } from '@/lib/mailer';

/*
 * These read as words, and must stay in step with the durations configured
 * in auth.ts. An email that promises fifteen minutes for a link that dies
 * in five produces support tickets nobody can reproduce.
 */
const MAGIC_LINK_EXPIRY = '15 minutes';
const VERIFICATION_EXPIRY = '1 hour';
const RESET_EXPIRY = '1 hour';

type Composed = Omit<OutgoingEmail, 'to'>;

/** The sign-in link. */
export function composeMagicLinkEmail({ url }: { url: string }): Composed {
  return {
    subject: 'Sign in to Infotech Skills',
    ...renderActionEmail({
      heading: 'Sign in to Infotech Skills',
      intro: 'Use this link to sign in',
      url,
      action: 'Sign in',
      expiry: MAGIC_LINK_EXPIRY,
      /*
       * Anyone can type anyone's address into the sign-in form, so this
       * email reaches people who did not ask for it by design. Without
       * this sentence it reads as "someone is in your account".
       */
      ifNotYou:
        'If you did not ask to sign in, you can ignore this email. Nobody can get into your account without this link.',
    }),
  };
}

/** Confirm that the address belongs to whoever signed up with it. */
export function composeVerificationEmail({ url }: { url: string }): Composed {
  return {
    subject: 'Confirm your email address',
    ...renderActionEmail({
      heading: 'Confirm your email address',
      intro: 'Confirm this address to finish setting up your account',
      url,
      action: 'Confirm your email',
      expiry: VERIFICATION_EXPIRY,
      /*
       * The important one in this file. Password sign-up lets anybody
       * type anybody's address, so this email is the first thing the real
       * owner of a misused address sees — and until they click it, the
       * account cannot be signed into at all. Saying so is what turns a
       * confusing email into a reassuring one.
       */
      ifNotYou:
        'If you did not create an account, you can ignore this email. The account cannot be used until this address is confirmed.',
    }),
  };
}

/** Set a new password. */
export function composeResetPasswordEmail({ url }: { url: string }): Composed {
  return {
    subject: 'Reset your Infotech Skills password',
    ...renderActionEmail({
      heading: 'Reset your password',
      intro: 'Use this link to choose a new password',
      url,
      action: 'Choose a new password',
      expiry: RESET_EXPIRY,
      /*
       * "Your password has not changed" is the sentence that stops this
       * email causing a panic. Receiving it means somebody typed your
       * address into a form, which is not the same as somebody being in
       * your account, and the difference is not obvious at a glance.
       */
      ifNotYou:
        'If you did not ask to reset it, you can ignore this email. Your password has not changed.',
    }),
  };
}

export async function sendMagicLinkEmail(data: {
  email: string;
  url: string;
}): Promise<void> {
  await sendEmail({ to: data.email, ...composeMagicLinkEmail(data) });
}

export async function sendVerificationEmail(data: {
  email: string;
  url: string;
}): Promise<void> {
  await sendEmail({ to: data.email, ...composeVerificationEmail(data) });
}

export async function sendResetPasswordEmail(data: {
  email: string;
  url: string;
}): Promise<void> {
  await sendEmail({ to: data.email, ...composeResetPasswordEmail(data) });
}
