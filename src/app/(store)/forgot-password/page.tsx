/**
 * forgot-password/page.tsx
 * Ask for a password-reset link.
 * Called by: the "Forgot your password?" link on the sign-in form.
 *
 * Note what this page does NOT do: it does not redirect a signed-in
 * visitor away, which every other auth page here does.
 *
 * That is deliberate. Somebody who is still signed in on this browser but
 * suspects their password is known to somebody else has a real reason to be
 * here, and bouncing them to /account would be telling them to go away at
 * the exact moment they are trying to lock the door. The reset flow ends
 * every other session, which is precisely what they want.
 */
import type { Metadata } from 'next';
import { ForgotPasswordForm } from '@/features/auth';

export const metadata: Metadata = {
  title: 'Forgot your password',
  description: 'Ask for a link to choose a new Infotech Skills password.',
  robots: { index: false, follow: false },
};

/*
 * Static. Unlike the other auth pages this one reads no session and no
 * search parameters, so there is nothing to make it dynamic — it is
 * prerendered at build time like the catalogue, and only the form inside it
 * does any work.
 */

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-6 sm:py-24">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        Forgot your password
      </h1>
      <p className="text-fg-muted mb-8 text-base">
        Tell us the email address on your account and we will send you a link
        for choosing a new password.
      </p>

      <ForgotPasswordForm />
    </div>
  );
}
