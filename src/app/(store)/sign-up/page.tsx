/**
 * sign-up/page.tsx
 * Create an account with a password.
 * Called by: the "Create an account" link on the sign-in page.
 *
 * A server component wrapping one client component — the shape to reach
 * for by default, with the interactive part as a leaf rather than a wrapper
 * around the whole route. The heading and copy here ship no JavaScript.
 *
 * This page takes no `returnTo`. Signing up cannot deliver you to a
 * protected page, because the account is not signed in when the form
 * succeeds: the confirmation email is the next step, and the link in it
 * carries its own destination. Accepting a `returnTo` here would mean
 * carrying it through an email round trip for no benefit, and every extra
 * place a redirect target is stored is another place to get it wrong.
 */
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignUpForm } from '@/features/auth';
import { googleIsConfigured } from '@/features/auth/server/auth';
import { getCurrentUser } from '@/features/auth/server/session';

export const metadata: Metadata = {
  title: 'Create an account',
  description:
    'Create an Infotech Skills account to buy workbooks and keep them in your library.',

  /* Nothing here worth ranking, and a sign-up page found via search is a
   * page people arrive at expecting the thing they searched for. */
  robots: { index: false, follow: false },
};

/* Reads the session, so it cannot be prerendered. Stated rather than left
 * for Next to infer from a cookie read several files away. */
export const dynamic = 'force-dynamic';

export default async function SignUpPage() {
  /*
   * Somebody already signed in is sent on rather than shown this form —
   * not for security, there is nothing here to protect, but because a
   * sign-up page offered to a signed-in person reads as "you have no
   * account", and the next thing they do is make a second one.
   */
  const user = await getCurrentUser();
  if (user) redirect('/account');

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-6 sm:py-24">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        Create your account
      </h1>
      <p className="text-fg-muted mb-8 text-base">
        Your workbooks stay in your library for good — you can download them
        again whenever you need to.
      </p>

      <SignUpForm googleEnabled={googleIsConfigured()} />
    </div>
  );
}
