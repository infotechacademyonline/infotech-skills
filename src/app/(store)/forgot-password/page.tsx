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
 * Rendered per request, like every other page in this group.
 *
 * The comment that used to sit here said the opposite: that because this
 * page reads no session and no search parameters there was nothing to make
 * it dynamic, so it was "prerendered at build time like the catalogue".
 * Both halves were wrong, and the second explains the first.
 *
 * The catalogue stopped being prerendered at build time on purpose - see
 * the long note in workbooks/[slug]/page.tsx. A build that reaches into a
 * database is not reproducible, and `docker build` has no route to one.
 *
 * And this page reads no data itself, but it does not render alone: the
 * (store) layout wraps it in SiteHeader, which awaits catalog().getTracks()
 * to build the nav. Prerendering this page therefore ran that query at
 * build time. Every sibling here already carries force-dynamic, so this was
 * the only page in the group still being exported at build - which is why
 * the whole production build and the Docker image both died on this one
 * route with ECONNREFUSED 127.0.0.1:5432.
 *
 * Nothing caught it locally, because a developer's machine has Postgres
 * running on that exact port. It took the CI build job, which deliberately
 * builds with no database, to say so.
 */
export const dynamic = 'force-dynamic';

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
