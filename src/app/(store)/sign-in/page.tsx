/**
 * sign-in/page.tsx
 * The way into an account: a password, or a link emailed instead.
 * Called by: the header's account menu, and every requireUser() redirect.
 *
 * A server component wrapping one client component. The page itself has
 * nothing interactive about it — heading, copy, and a form — so only the
 * form ships JavaScript. This is the shape to reach for by default: a
 * Client Component as a leaf, not as a wrapper around the route.
 *
 * Someone already signed in is sent on rather than shown this form. Not for
 * security — there is nothing here to protect — but because a sign-in page
 * offered to a signed-in person reads as "you are not signed in", and the
 * first thing they do is sign in again.
 */
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignInForm } from '@/features/auth';
import { AuthShell } from '@/features/auth/components/auth-shell';
import { canUseAdminPanel } from '@/features/auth/roles';
import { googleIsConfigured } from '@/features/auth/server/auth';
import {
  getCurrentUser,
  isSafeReturnPath,
} from '@/features/auth/server/session';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to Infotech Skills to reach your library.',

  /*
   * Keep this page out of search results. It has no content worth ranking,
   * and a sign-in page in an index is a page people arrive at from Google
   * expecting the thing they searched for.
   */
  robots: { index: false, follow: false },
};

/*
 * Reads the session, so it cannot be prerendered. Stated explicitly rather
 * than left for Next to infer: `force-dynamic` here is a fact about the
 * page, and inferring it from a cookie read several files away is the kind
 * of implicit behaviour that surprises somebody later.
 */
export const dynamic = 'force-dynamic';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  /*
   * Where to go after signing in. Checked before it is used, and dropped
   * silently if it is not a path on this site — see isSafeReturnPath for
   * why `//evil.example` passes a naive test and must not pass this one.
   *
   * An array arrives when the parameter is repeated (?returnTo=a&returnTo=b);
   * isSafeReturnPath rejects anything that is not a string, so the
   * duplicate case needs no separate branch.
   */
  const returnTo = isSafeReturnPath(params.returnTo)
    ? params.returnTo
    : undefined;

  const user = await getCurrentUser();
  if (user) {
    redirect(
      canUseAdminPanel(user.role)
        ? '/admin/dashboard'
        : (returnTo ?? '/dashboard'),
    );
  }

  /*
   * A link that did not work. Better Auth sends every failure here as
   * `?error=CODE`; see errorCallbackURL in the sign-in form.
   *
   * Only one message is shown, for every code, and that is deliberate:
   * used, expired and forged are the three ways a token fails, they are
   * indistinguishable to an honest visitor, and spelling out which one
   * happened tells someone probing the site whether a token they guessed
   * ever existed. "Ask for a new one" is the action in all three cases.
   */
  const linkFailed = typeof params.error === 'string';

  /*
   * Arrived here from a completed password reset. The reset revokes every
   * session — including the one it creates — so this page is where the
   * flow genuinely ends, and without a word of confirmation it looks like
   * the reset silently failed and dumped you back at the start.
   */
  const justReset = params.reset === '1';
  const freeClaim = params.claim === 'free';
  const accountDeleted = params.deleted === '1';

  return (
    <AuthShell
      title="Sign in"
      lead="Sign in with your password, or have a one-time link emailed to you instead — whichever you set up."
      panelHeading="Everything you have bought, waiting where you left it."
    >
      {justReset && (
        <p
          /*
           * `status`, not `alert`: good news, announced politely after
           * whatever the screen reader is already saying rather than
           * interrupting it.
           */
          role="status"
          className="border-border-default bg-bg-raised text-fg mb-6 rounded-lg border px-4 py-3 text-sm"
        >
          Your password has been changed. Signing in again is the last step — we
          ended every session on the old password, including this one.
        </p>
      )}

      {freeClaim && (
        <p
          role="status"
          className="border-accent/30 bg-accent-subtle text-fg mb-6 rounded-lg border px-4 py-3 text-sm"
        >
          Your free copy is reserved. Sign in with the same email to open it in
          your library.
        </p>
      )}

      {accountDeleted && (
        <p
          role="status"
          className="border-success/30 bg-success/10 text-success mb-6 rounded-lg border px-4 py-3 text-sm"
        >
          Your account was deleted and personal details were redacted.
        </p>
      )}

      {linkFailed && (
        <p
          role="alert"
          className="border-danger/30 bg-danger/10 text-fg mb-6 rounded-lg border px-4 py-3 text-sm"
        >
          That sign-in link no longer works — they expire after 15 minutes and
          can only be used once. Sign in with your password below, or ask for a
          new link.
        </p>
      )}

      {/*
       * googleIsConfigured() is read on the SERVER and passed down. The
       * credentials are server-only, so the form cannot answer this for
       * itself, and a NEXT_PUBLIC_ flag would be a second copy of the
       * same fact that could disagree with the auth config.
       */}
      <SignInForm
        {...(returnTo ? { returnTo } : {})}
        googleEnabled={googleIsConfigured()}
      />
    </AuthShell>
  );
}
