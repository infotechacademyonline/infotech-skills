/**
 * reset-password/page.tsx
 * Choose a new password, if the link is still good.
 * Called by: Better Auth's reset-password endpoint, which redirects here
 * with `?token=…` after it has checked the token.
 *
 * ── Why the token is read here and not in the form ─────────────────────
 *
 * This page's whole job is to decide which of two things to render: a form,
 * or an explanation that the link is dead. Making that decision on the
 * server means a visitor with an expired link never sees a password field
 * at all — they get the reason and the way forward in one page load,
 * instead of typing a new password twice and only then being told it was
 * pointless.
 *
 * ── The error cases ────────────────────────────────────────────────────
 *
 * There are two, and they arrive differently. A token that was already
 * used, has expired, or never existed is rejected by Better Auth's
 * endpoint, which redirects here with `?error=…` and no token. A link that
 * was mangled in an email client arrives with no token and no error. Both
 * end up in the same branch, because the advice is identical: ask for a
 * new one. Spelling out which failure it was would tell somebody probing
 * the site whether a token they guessed ever existed.
 */
import type { Metadata } from 'next';
import { ResetPasswordForm } from '@/features/auth';

export const metadata: Metadata = {
  title: 'Choose a new password',
  description: 'Set a new password for your Infotech Skills account.',
  robots: { index: false, follow: false },
};

/*
 * Reads search parameters, so it cannot be prerendered. Also: a page whose
 * URL contains a single-use credential has no business being cached
 * anywhere, by us or by anything in front of us.
 */
export const dynamic = 'force-dynamic';

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  /*
   * `typeof === 'string'` rather than a truthiness check. A repeated
   * parameter (?token=a&token=b) arrives as an array, and an array would
   * sail through `if (params.token)` and then be handed to the form as a
   * token it cannot use.
   */
  const token = typeof params.token === 'string' ? params.token : null;

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16 sm:px-6 sm:py-24">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        {token ? 'Choose a new password' : 'That link no longer works'}
      </h1>

      {token ? (
        <>
          <p className="text-fg-muted mb-8 text-base">
            Pick something you have not used anywhere else. We check new
            passwords against known breach lists, so a password that has leaked
            elsewhere will be refused.
          </p>
          <ResetPasswordForm token={token} />
        </>
      ) : (
        <>
          <p className="text-fg-muted mb-8 text-base">
            Reset links can only be used once and expire after an hour. Ask for
            a new one and it will arrive in a moment.
          </p>
          <a
            href="/forgot-password"
            className="text-accent text-sm underline underline-offset-4"
          >
            Send me a new reset link
          </a>
        </>
      )}
    </div>
  );
}
