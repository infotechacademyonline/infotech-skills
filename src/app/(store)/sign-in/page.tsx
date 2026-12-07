/**
 * sign-in/page.tsx
 * The one way into an account: type your email, get a link.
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
import {
  getCurrentUser,
  isSafeReturnPath,
} from '@/features/auth/server/session';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to Infotech Skills to reach your workbook library.',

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
  if (user) redirect(returnTo ?? '/account');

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

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-6 sm:py-24">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        Sign in
      </h1>
      <p className="text-fg-muted mb-8 text-base">
        Enter your email and we will send you a link. New here? The same link
        creates your account.
      </p>

      {linkFailed && (
        <p
          role="alert"
          className="border-danger/30 bg-danger/10 text-fg mb-6 rounded-lg border px-4 py-3 text-sm"
        >
          That sign-in link no longer works — they expire after 15 minutes and
          can only be used once. Ask for a new one below.
        </p>
      )}

      <SignInForm {...(returnTo ? { returnTo } : {})} />
    </div>
  );
}
