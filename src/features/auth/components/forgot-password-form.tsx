'use client';

/**
 * forgot-password-form.tsx
 * Ask for an email address, send a reset link.
 * Called by: src/app/(store)/forgot-password/page.tsx
 *
 * The shortest of the four forms, and the one with the most careful
 * behaviour: it shows "check your email" whether or not the address has an
 * account.
 *
 * That is not a shortcut — it mirrors what the server already does. The
 * request-password-reset endpoint answers identically for a real address
 * and a made-up one ("If this email exists in our system, check your email
 * for the reset link"), verified by hand against the running server. If
 * this form branched on the answer it would undo that work and turn the
 * page into an account-existence oracle: type an address, read which of
 * two screens appears.
 *
 * So `error` is only ever an infrastructure failure here — the request did
 * not complete at all — and the success path makes no claim about whether
 * an email was actually sent. The copy is written to be true in both
 * cases, which is why it says "if you have an account" rather than "we
 * sent you a link".
 */

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '../client';
import { CheckYourEmail, EmailField, FormError } from './fields';

type Status =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'sent'; email: string }
  | { kind: 'error' };

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const emailId = useId();
  const errorId = useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const address = email.trim();
    if (!address) return;

    setStatus({ kind: 'working' });

    const { error } = await authClient.requestPasswordReset({
      email: address,

      /*
       * Where the link in the email lands. Better Auth's own endpoint
       * consumes the token first and then forwards here with `?token=…`,
       * which is what the reset form reads.
       */
      redirectTo: '/reset-password',
    });

    if (error) {
      /*
       * Reached only when the request itself failed — the network dropped,
       * our mail server refused the message. NOT when the address is
       * unknown: that case succeeds, by design, on the server.
       */
      setStatus({ kind: 'error' });
      return;
    }

    setStatus({ kind: 'sent', email: address });
  }

  if (status.kind === 'sent') {
    return (
      <CheckYourEmail
        address={status.email}
        onBack={() => setStatus({ kind: 'idle' })}
        backLabel="Try a different email"
        /*
         * The panel must not open with "We sent it to …", because we do not
         * know whether anything was sent — and must not know, since that is
         * the whole point of the server answering identically for a known
         * and an unknown address. Every word below is true in both cases.
         */
        assertSent={false}
      >
        If there is an account for{' '}
        <strong className="text-fg break-all">{status.email}</strong>, a link
        for choosing a new password is on its way to it. The link works once and
        expires in an hour.
      </CheckYourEmail>
    );
  }

  const isWorking = status.kind === 'working';
  const failed = status.kind === 'error';

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <EmailField
        id={emailId}
        value={email}
        onChange={setEmail}
        disabled={isWorking}
        describedBy={failed ? errorId : undefined}
        invalid={failed}
      />

      {failed && (
        <FormError id={errorId}>
          We could not send that just now. Please try again in a minute.
        </FormError>
      )}

      <Button type="submit" disabled={isWorking} className="w-full">
        {isWorking ? 'Sending…' : 'Email me a reset link'}
      </Button>

      <p className="text-fg-subtle border-border-default border-t pt-4 text-xs">
        Remembered it?{' '}
        <a href="/sign-in" className="text-accent underline underline-offset-4">
          Back to sign in
        </a>
        .
      </p>
    </form>
  );
}
