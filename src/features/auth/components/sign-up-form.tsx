'use client';

/**
 * sign-up-form.tsx
 * Create an account with a name, an email address and a password.
 * Called by: src/app/(store)/sign-up/page.tsx
 *
 * ── What happens after a successful submit ──────────────────────────────
 *
 * Nothing visible, which surprises people reading the code. The account is
 * created but `autoSignIn` is false and `requireEmailVerification` is true
 * (see server/auth.ts), so the response carries no session cookie and the
 * form switches to "check your email" instead of navigating.
 *
 * That is on purpose. Without it, anyone can register an address they do
 * not control — a competitor's, a colleague's — pick the password, and be
 * signed in as that account until the real owner notices. Worse, once
 * purchases are attached to it, the real owner cannot take it back without
 * support. Confirming the address first costs one email round trip and
 * closes that hole completely.
 *
 * ── On telling people their account already exists ─────────────────────
 *
 * The sign-in form deliberately gives one generic message for every
 * failure, so it cannot be used to find out who has an account here. This
 * form does the opposite: USER_ALREADY_EXISTS is shown plainly, with a link
 * to sign in.
 *
 * That is not an oversight, and it is worth being clear about the
 * reasoning. A sign-up endpoint cannot hide the fact: it either creates the
 * account or it does not, and the HTTP response says which regardless of
 * what this form chooses to render. Hiding it in the UI would therefore buy
 * no privacy at all, while leaving somebody who simply forgot they had an
 * account staring at a form that refuses them for no stated reason. The
 * disclosure is in the endpoint; pretending otherwise in the browser is
 * theatre that only costs the honest visitor.
 *
 * The real mitigation for enumeration here is rate limiting, which belongs
 * in front of the endpoint rather than in this file, and is recorded as
 * outstanding in docs/IMPLEMENTATION-PLAN.md.
 */

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '../client';
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from '../password';
import {
  CheckYourEmail,
  EmailField,
  FormError,
  inputClasses,
  labelClasses,
  PasswordField,
} from './fields';
import { GoogleButton, OrDivider } from './google-button';

type Status =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'created'; email: string }
  /** `message` may come from the server when the server wrote it for people. */
  | { kind: 'error'; message: string; existing?: boolean };

export function SignUpForm({
  /** Whether to offer Google. See the note in sign-in-form.tsx. */
  googleEnabled = false,
}: {
  googleEnabled?: boolean;
} = {}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const address = email.trim();
    const person = name.trim();
    if (!address || !person) return;

    setStatus({ kind: 'working' });

    const { error } = await authClient.signUp.email({
      name: person,
      email: address,
      password,

      /*
       * Where the confirmation link lands once it has been clicked. The
       * account is signed in at that point (autoSignInAfterVerification),
       * so sending them to the library rather than back to a form is the
       * whole point of the round trip.
       */
      callbackURL: '/dashboard',
    });

    if (!error) {
      setStatus({ kind: 'created', email: address });
      return;
    }

    if (error.code === 'USER_ALREADY_EXISTS') {
      setStatus({
        kind: 'error',
        message: 'There is already an account with that email address.',
        existing: true,
      });
      return;
    }

    /*
     * PASSWORD_COMPROMISED and PASSWORD_TOO_SHORT both arrive with a
     * message we wrote ourselves, in server/auth.ts, for exactly this
     * spot — the breached-password one explains that it is not about
     * looking strong, it is that attackers already hold this password.
     * Passing it through beats paraphrasing it here in a second place.
     *
     * `error.message` is from our own server, not from the visitor, and
     * React escapes it on the way into the DOM in any case.
     */
    setStatus({
      kind: 'error',
      message:
        error.message ??
        'We could not create that account just now. Please try again in a minute.',
    });
  }

  if (status.kind === 'created') {
    return (
      <CheckYourEmail address={status.email}>
        Click the link in it to confirm your address — that signs you in and
        finishes setting up your account. The link expires in an hour.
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
           * Worth offering here as much as on sign-in. Google gives us a
           * name, an address Google has already verified, and a picture —
           * so this path skips the password rules AND the confirmation
           * email, which is three fewer things to get wrong before
           * somebody can buy something.
           */}
          <GoogleButton label="Sign up with Google" />
          <OrDivider />
        </>
      )}

      <div>
        <label htmlFor={nameId} className={labelClasses}>
          Your name
        </label>
        <input
          id={nameId}
          name="name"
          type="text"
          required
          /*
           * `name`, the standard token for a full name in one field. One
           * field rather than two: this store sells to individuals across
           * several countries, and "first name / last name" is wrong for a
           * large share of the world's names.
           */
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={isWorking}
          className={inputClasses}
          placeholder="Ada Lovelace"
        />
      </div>

      <EmailField
        id={emailId}
        value={email}
        onChange={setEmail}
        disabled={isWorking}
        describedBy={failed ? errorId : undefined}
        invalid={failed}
      />

      <PasswordField
        id={passwordId}
        value={password}
        onChange={setPassword}
        disabled={isWorking}
        describedBy={failed ? errorId : undefined}
        invalid={failed}
        label="Choose a password"
        /*
         * `new-password`. This is the token that makes a password manager
         * offer to generate and save a strong one instead of filling an
         * existing password in. Getting it wrong is how people end up
         * reusing a password on a site that went to the trouble of
         * checking breach lists.
         */
        autoComplete="new-password"
        /*
         * minLength only stops the obviously-too-short submit before it
         * leaves the browser. The rule is enforced on the server; this is
         * a courtesy, and both read the same constant.
         */
        minLength={MIN_PASSWORD_LENGTH}
        hint={PASSWORD_HINT}
      />

      {failed && (
        <FormError id={errorId}>
          {status.message}
          {status.existing && (
            <>
              {' '}
              <a href="/sign-in" className="underline underline-offset-4">
                Sign in instead
              </a>
              .
            </>
          )}
        </FormError>
      )}

      <Button type="submit" disabled={isWorking} className="w-full">
        {isWorking ? 'Creating your account…' : 'Create account'}
      </Button>

      <p className="text-fg-subtle border-border-default border-t pt-4 text-xs">
        Already have an account?{' '}
        <a href="/sign-in" className="text-accent underline underline-offset-4">
          Sign in
        </a>
        .
      </p>
    </form>
  );
}
