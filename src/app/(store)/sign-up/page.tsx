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
import { AuthShell } from '@/features/auth/components/auth-shell';
import { googleIsConfigured } from '@/features/auth/server/auth';
import { getCurrentUser } from '@/features/auth/server/session';

export const metadata: Metadata = {
  title: 'Create an account',
  description:
    'Create an Infotech Skills account to buy what you learn with and keep it in your library.',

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
  if (user) redirect('/dashboard');

  return (
    <AuthShell
      title="Create your account"
      lead="It takes a moment, and your library is yours from then on."
      panelHeading="Buy it once. Keep it for good."
    >
      <SignUpForm googleEnabled={googleIsConfigured()} />
    </AuthShell>
  );
}
