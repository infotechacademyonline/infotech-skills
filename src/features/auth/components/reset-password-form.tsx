'use client';

/**
 * reset-password-form.tsx
 * Choose a new password, using the token from the email.
 * Called by: src/app/(store)/reset-password/page.tsx
 *
 * ── Where the token comes from ─────────────────────────────────────────
 *
 * The link in the email does not point here. It points at Better Auth's
 * own endpoint, which checks the token, marks it used, and only then
 * redirects to this page with `?token=…` in the URL. So by the time this
 * form renders, the token has already been validated once — but it is
 * still the thing that authorises the change, which is why it is submitted
 * with the new password rather than trusted from the page load.
 *
 * The token is passed in as a prop from the server component rather than
 * read here with useSearchParams. Two reasons: the page can then say "this
 * link has expired" before rendering a form that cannot work, and this
 * component stays a plain function of its props, which is what makes it
 * testable without a router.
 *
 * ── Every existing session dies, including the new one ─────────────────
 *
 * `revokeSessionsOnPasswordReset: true` in server/auth.ts. This matters
 * more than it looks. The reason somebody resets a password is often that
 * somebody else has it; without this, the intruder's session survives the
 * reset untouched and they keep their access while the owner believes they
 * have just locked the door.
 *
 * It revokes EVERY session, and that includes the one the reset itself
 * creates a moment earlier. Checked rather than assumed: after a reset the
 * sessions table held zero rows for the account, and the other browser
 * that was signed in landed back on the sign-in page.
 *
 * Which is why this form sends you to /sign-in and not to /account. The
 * first version went to /account, and it LOOKED like it worked — the page
 * said "You are signed in" with the right email address on it. That was
 * the five-minute signed cookie cache answering from a session that no
 * longer existed, and the next click signed them out with no explanation.
 * A redirect that depends on a cache being stale is a redirect that breaks
 * the moment the cache is tuned, and it was never telling the truth.
 *
 * So the destination is the sign-in page with `?reset=1`, which renders a
 * confirmation above a form already pointed at the thing to do next.
 */

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '../client';
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from '../password';
import { FormError, PasswordField } from './fields';

type Status =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'error'; message: string };

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const passwordId = useId();
  const confirmId = useId();
  const errorId = useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (password !== confirm) {
      /*
       * Checked in the browser and nowhere else, which is correct: this is
       * not a security rule, it is a typo guard. The server has no opinion
       * about the second field and never sees it. A mistyped password that
       * reached the server would be accepted — and the person would be
       * locked out of an account they had just reset.
       */
      setStatus({
        kind: 'error',
        message: 'Those two passwords do not match.',
      });
      return;
    }

    setStatus({ kind: 'working' });

    const { error } = await authClient.resetPassword({
      newPassword: password,
      token,
    });

    if (error) {
      /*
       * `error.message` is ours — the breached-password and too-short
       * messages are both written in server/auth.ts for a person to read.
       * The fallback covers a token that expired between the page loading
       * and the button being pressed, which is the one case with no
       * server-authored sentence.
       */
      setStatus({
        kind: 'error',
        message:
          error.message ??
          'We could not change that password. The link may have expired — ask for a new one.',
      });
      return;
    }

    /*
     * Clear this browser's cookies before going anywhere, and this call
     * is not optional — leaving it out produced a bug that took two
     * attempts to pin down.
     *
     * Better Auth keeps a five-minute signed copy of the session in a
     * second cookie (`session_data`) so that reading a session costs no
     * database query. The reset deleted every session row, but it does
     * NOT reach into this browser and remove that cached copy. So for up
     * to five minutes afterwards the server still answers "signed in"
     * from the cache:
     *
     *   - sending the person to /account showed "You are signed in" for a
     *     session that no longer existed, then signed them out on their
     *     next click
     *   - sending them to /sign-in was no better, because that page
     *     redirects signed-in visitors away — straight back to /account,
     *     the page that lies
     *
     * Fixing the destination without clearing the cache just moves the
     * problem. signOut() is what actually removes the two cookies.
     *
     * Its failure is ignored on purpose. There is no session left for the
     * server to revoke, so the call may well answer with an error, and
     * that error is irrelevant: the cookies are cleared either way, and
     * there is nothing useful to tell somebody whose password change
     * already succeeded.
     */
    await authClient.signOut().catch(() => {});

    /*
     * A full page load rather than router.push, because the cookies just
     * changed and every server component that reads them has to re-render
     * against the new ones.
     */
    window.location.assign('/sign-in?reset=1');
  }

  const isWorking = status.kind === 'working';
  const failed = status.kind === 'error';

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <PasswordField
        id={passwordId}
        value={password}
        onChange={setPassword}
        disabled={isWorking}
        describedBy={failed ? errorId : undefined}
        invalid={failed}
        label="New password"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        hint={PASSWORD_HINT}
      />

      <PasswordField
        id={confirmId}
        value={confirm}
        onChange={setConfirm}
        disabled={isWorking}
        describedBy={failed ? errorId : undefined}
        invalid={failed}
        label="New password again"
        autoComplete="new-password"
      />

      {failed && <FormError id={errorId}>{status.message}</FormError>}

      <Button type="submit" disabled={isWorking} className="w-full">
        {isWorking ? 'Saving…' : 'Set new password'}
      </Button>

      <p className="text-fg-subtle text-xs">
        Changing your password signs you out everywhere — on your phone, on any
        other browser, and here. That is deliberate: if somebody else had your
        old password, this is what removes them. You will sign in again with the
        new one.
      </p>
    </form>
  );
}
