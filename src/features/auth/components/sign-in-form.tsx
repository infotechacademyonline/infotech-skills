'use client';

/**
 * sign-in-form.tsx
 * Sign in with a password, or have a link emailed instead.
 * Called by: src/app/(store)/sign-in/page.tsx
 *
 * This has to be a Client Component, and it is worth being precise about
 * why, because almost everything else in this app is not. The form does not
 * navigate on failure: it has to say what went wrong in the same place,
 * keep what was typed, and show a pending state while the request is out.
 * That is state held in the browser, which is what `useState` is for.
 *
 * ── Why two methods on one page ────────────────────────────────────────
 *
 * The obvious design is two pages, /sign-in and /sign-in/link. It is the
 * wrong one. Somebody who signed up with a magic link three months ago
 * does not remember which method they used; they remember their email
 * address. Making them guess the right URL first is a dead end with no
 * error message. One page with a toggle means the wrong guess costs one
 * click instead of a support email.
 *
 * The toggle is a <button type="button">, not a link and not a submit. A
 * link would navigate and lose the typed address; a bare <button> inside a
 * <form> defaults to type="submit", which would send the form every time
 * somebody switched mode. That default is the single most common bug in
 * hand-written forms.
 *
 * ── Why every failure says the same thing ──────────────────────────────
 *
 * With one exception, every error below renders one generic sentence. This
 * is deliberate and it is the main security property of this file. If the
 * form said "no account with that email" for an unknown address and "wrong
 * password" for a known one, it would be a free tool for working out who
 * has an account here — type addresses, read the difference. That matters
 * for a store selling professional-certification material, where the
 * customer list is itself worth something.
 *
 * The one exception is EMAIL_NOT_VERIFIED, and it is safe because you only
 * reach it by supplying the correct password for that address. At that
 * point you are the account holder, so telling you to check your inbox
 * reveals nothing you did not already know.
 */

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '../client';
import { CheckYourEmail, EmailField, FormError, PasswordField } from './fields';
import { GoogleButton, OrDivider } from './google-button';

type Mode = 'password' | 'magic-link';

type Status =
  | { kind: 'idle' }
  | { kind: 'working' }
  /** A link or a confirmation email is on its way; `what` picks the wording. */
  | { kind: 'sent'; email: string; what: 'link' | 'verification' }
  | { kind: 'error'; message: string };

/** The sentence shown for anything that is not EMAIL_NOT_VERIFIED. */
const GENERIC_FAILURE =
  'That email and password did not match an account. Check them and try again.';

export function SignInForm({
  returnTo,
  errorCallbackURL = '/sign-in',
  showSignUp = true,
  /**
   * Whether to offer Google.
   *
   * Passed down from the page rather than read here, because the answer
   * lives in server-only environment variables. The alternative is a
   * NEXT_PUBLIC_ flag, which would be a second copy of the same fact and
   * could disagree with the one the auth config reads — a button with no
   * endpoint behind it. A prop cannot drift.
   */
  googleEnabled = false,
}: {
  returnTo?: string;
  errorCallbackURL?: string;
  showSignUp?: boolean;
  googleEnabled?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  /*
   * useId, not hard-coded strings. The id has to be unique in the document
   * for the <label> to point at the right input, and a component cannot
   * know whether it has been rendered twice on a page.
   */
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();

  /** Where a successful sign-in lands. Validated server-side already. */
  const callbackURL = returnTo ?? '/dashboard';

  async function signInWithPassword(address: string) {
    const { error } = await authClient.signIn.email({
      email: address,
      password,
      callbackURL,
    });

    if (!error) {
      /*
       * A full page load, not router.push. The session cookie was just
       * set by the response to the request above, and every server
       * component that reads it — the header, the account page — has to be
       * re-rendered against the new cookie. A client-side navigation would
       * reuse the cached render from before sign-in.
       */
      window.location.assign(callbackURL);
      return;
    }

    if (error.code === 'EMAIL_NOT_VERIFIED') {
      /*
       * Better Auth has already sent a fresh confirmation email at this
       * point (emailVerification.sendOnSignIn), so there is nothing to do
       * here but say so. Safe to be specific — see the file comment.
       */
      setStatus({ kind: 'sent', email: address, what: 'verification' });
      return;
    }

    /*
     * A rate limit is not a wrong password, and saying so was a real bug.
     *
     * Better Auth limits anything under /sign-in to three attempts per ten
     * seconds. Until this branch existed, a 429 fell through to
     * GENERIC_FAILURE - so somebody who mistyped their password twice and
     * tried again was told, with total confidence, that their CORRECT
     * password did not match an account. The natural next step is to reset
     * a password that was never wrong.
     *
     * It cost real time to find, too: the end-to-end suite signs in four
     * times in a few seconds, and the failure it reported was "that email
     * and password did not match" on a password the test had just set. The
     * sign-up form showed "Too many requests" for the same condition,
     * which is what gave it away.
     *
     * No privacy argument against being specific here: the limit is keyed
     * on the caller's own IP, so the only thing disclosed is how often they
     * themselves have just tried.
     */
    if (error.status === 429) {
      setStatus({
        kind: 'error',
        message:
          'Too many sign-in attempts from here. Wait about ten seconds and ' +
          'try again — your password has not changed.',
      });
      return;
    }

    setStatus({ kind: 'error', message: GENERIC_FAILURE });
  }

  async function sendMagicLink(address: string) {
    const { error } = await authClient.signIn.magicLink({
      email: address,
      callbackURL,

      /*
       * Where a link that does NOT work sends you.
       *
       * Without this, Better Auth falls back to the success callback, so an
       * already-used link redirected to /account?error=…, which bounced off
       * requireUser() to the sign-in page with the error stripped. The
       * visitor saw an empty form and no reason — the most common complaint
       * about magic links, and self-inflicted.
       */
      errorCallbackURL,
    });

    if (error) {
      /*
       * Same message whether the address exists or not. The real errors
       * are all about our infrastructure (SMTP refused it, rate limit hit)
       * and none of them are the visitor's to fix.
       */
      setStatus({
        kind: 'error',
        message:
          'We could not send that link just now. Please try again in a minute.',
      });
      return;
    }

    setStatus({ kind: 'sent', email: address, what: 'link' });
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const address = email.trim();
    if (!address) return;

    setStatus({ kind: 'working' });

    if (mode === 'password') {
      await signInWithPassword(address);
    } else {
      await sendMagicLink(address);
    }
  }

  if (status.kind === 'sent') {
    return (
      <CheckYourEmail
        address={status.email}
        onBack={() => setStatus({ kind: 'idle' })}
      >
        {status.what === 'link'
          ? 'The sign-in link works once and expires in 15 minutes.'
          : 'Confirm your address with the link in it, then sign in. The link expires in an hour.'}
      </CheckYourEmail>
    );
  }

  const isWorking = status.kind === 'working';
  const failed = status.kind === 'error';

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {googleEnabled && (
        <>
          {/*
           * Above the email form, because somebody who uses Google wants
           * one click and should not have to read past a form they are not
           * going to fill in. It is also where every other site puts it,
           * and sign-in is the wrong place to be original.
           */}
          <GoogleButton
            callbackURL={callbackURL}
            errorCallbackURL={errorCallbackURL}
            label="Sign in with Google"
          />
          <OrDivider />
        </>
      )}

      <EmailField
        id={emailId}
        value={email}
        onChange={setEmail}
        disabled={isWorking}
        describedBy={failed ? errorId : undefined}
        invalid={failed}
      />

      {mode === 'password' && (
        <PasswordField
          id={passwordId}
          value={password}
          onChange={setPassword}
          disabled={isWorking}
          describedBy={failed ? errorId : undefined}
          invalid={failed}
          /*
           * `current-password`, because this field asks for one that
           * already exists. `new-password` here would make a password
           * manager offer to GENERATE one on the sign-in form.
           */
          autoComplete="current-password"
        />
      )}

      {failed && <FormError id={errorId}>{status.message}</FormError>}

      <Button type="submit" disabled={isWorking} className="w-full">
        {isWorking
          ? mode === 'password'
            ? 'Signing in…'
            : 'Sending…'
          : mode === 'password'
            ? 'Sign in'
            : 'Email me a sign-in link'}
      </Button>

      <div className="text-fg-subtle flex flex-wrap justify-between gap-x-4 gap-y-2 text-xs">
        <button
          type="button"
          onClick={() => {
            setMode(mode === 'password' ? 'magic-link' : 'password');
            /*
             * Clear the error and the password, keep the email. The error
             * described the other method and would be confusing left up;
             * the address is the thing nobody wants to retype.
             */
            setStatus({ kind: 'idle' });
            setPassword('');
          }}
          className="text-accent underline underline-offset-4"
        >
          {mode === 'password'
            ? 'Email me a link instead'
            : 'Use my password instead'}
        </button>

        {mode === 'password' && (
          <a
            href="/forgot-password"
            className="text-accent underline underline-offset-4"
          >
            Forgot your password?
          </a>
        )}
      </div>

      {showSignUp && (
        <p className="text-fg-subtle border-border-default border-t pt-4 text-xs">
          New here?{' '}
          <a
            href="/sign-up"
            className="text-accent underline underline-offset-4"
          >
            Create an account
          </a>
          .
        </p>
      )}
    </form>
  );
}
