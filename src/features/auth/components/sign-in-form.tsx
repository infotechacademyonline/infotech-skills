'use client';

/**
 * sign-in-form.tsx
 * Ask for an email address, send a magic link, say so.
 * Called by: src/app/(store)/sign-in/page.tsx
 *
 * This one has to be a Client Component, and it is worth being precise
 * about why, because almost everything else in this app is not. The form
 * does not navigate: on success the page it is on has to change into "check
 * your inbox" while staying put, and on failure it has to say what went
 * wrong in the same place. That is three states held in the browser, which
 * is what `useState` is for.
 *
 * A Server Action could do the submit — and will, for checkout — but it
 * would still need a client component around it to render the pending and
 * error states. The JavaScript cost is the same; this is shorter.
 *
 * The form still works the way a form works: a real <form> with a real
 * submit button, a real `type="email"` input, and `onSubmit` with
 * preventDefault. Pressing Return submits it, the browser offers to
 * autofill it, and a password manager recognises it.
 */

import { cn } from 'cn';
import { Mail } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '../client';

type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent'; email: string }
  | { kind: 'error'; message: string };

export function SignInForm({ returnTo }: { returnTo?: string }) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  /*
   * useId, not a hard-coded string. The id has to be unique in the
   * document for the <label> to point at the right input, and a component
   * cannot know whether it has been rendered twice on a page.
   */
  const emailId = useId();
  const errorId = useId();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const address = email.trim();
    if (!address) return;

    setStatus({ kind: 'sending' });

    const { error } = await authClient.signIn.magicLink({
      email: address,

      /*
       * Where the link drops you after it is verified. Validated on the
       * server before it is used (see isSafeReturnPath) — a value from a
       * query string is a value someone else may have chosen.
       */
      callbackURL: returnTo ?? '/account',

      /*
       * Where a link that does NOT work sends you.
       *
       * Without this, Better Auth falls back to the success callback, so a
       * link that had already been used redirected to /account?error=…,
       * which bounced off requireUser() to the sign-in page with the error
       * stripped. The visitor saw an empty form and no reason — the single
       * most common complaint about magic links, and self-inflicted.
       */
      errorCallbackURL: '/sign-in',
    });

    if (error) {
      /*
       * Deliberately vague, and deliberately the same message whether the
       * address exists or not. "No account with that email" is a free
       * tool for working out who has an account here, which matters for a
       * site people buy professional-certification material from.
       *
       * The real error is not shown because the useful ones are all about
       * our infrastructure (SMTP refused the message, rate limit hit) and
       * none of them are the visitor's to fix.
       */
      setStatus({
        kind: 'error',
        message:
          'We could not send that link just now. Please try again in a minute.',
      });
      return;
    }

    setStatus({ kind: 'sent', email: address });
  }

  if (status.kind === 'sent') {
    return (
      <div
        /*
         * role="status" so a screen reader announces this without the user
         * having to go looking for it. The page did not navigate, so
         * nothing else would tell them the form had succeeded.
         */
        role="status"
        className="border-border-default bg-bg-raised rounded-xl border p-6"
      >
        <Mail aria-hidden className="text-accent mb-3 size-6" />
        <h2 className="text-fg mb-2 text-lg font-semibold">Check your email</h2>
        <p className="text-fg-muted text-sm">
          We sent a sign-in link to{' '}
          <strong className="text-fg">{status.email}</strong>. It works once and
          expires in 15 minutes.
        </p>
        <button
          type="button"
          onClick={() => setStatus({ kind: 'idle' })}
          className="text-accent mt-4 text-sm underline underline-offset-4"
        >
          Use a different email
        </button>
      </div>
    );
  }

  const isSending = status.kind === 'sending';

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate={false}>
      <div>
        <label
          htmlFor={emailId}
          className="text-fg mb-2 block text-sm font-medium"
        >
          Email address
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          required
          /*
           * autoComplete tells the browser and password manager exactly
           * which field this is, so it can be filled in one tap on a
           * phone. "email" is the standard token; a guess like "username"
           * quietly turns that off.
           */
          autoComplete="email"
          inputMode="email"
          /*
           * No autoFocus, on purpose. It is the obvious thing to add to a
           * page with one field, and Biome's a11y rule rejects it for a
           * good reason: moving focus on load means a screen reader starts
           * mid-page, so the heading that says WHICH form this is never
           * gets announced. A sighted user loses nothing — the field is
           * the only thing on the page.
           */
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={isSending}
          aria-describedby={status.kind === 'error' ? errorId : undefined}
          aria-invalid={status.kind === 'error'}
          className={cn(
            'border-border-default bg-bg text-fg placeholder:text-fg-subtle',
            'focus-visible:border-ring focus-visible:ring-ring/50',
            'h-11 w-full rounded-lg border px-3.5 text-base outline-none',
            'transition-colors focus-visible:ring-3 disabled:opacity-50',
          )}
          placeholder="you@example.com"
        />
      </div>

      {status.kind === 'error' && (
        <p id={errorId} role="alert" className="text-danger text-sm">
          {status.message}
        </p>
      )}

      <Button type="submit" disabled={isSending} className="w-full">
        {isSending ? 'Sending…' : 'Email me a sign-in link'}
      </Button>

      <p className="text-fg-subtle text-xs">
        No password needed. We email you a link that signs you in.
      </p>
    </form>
  );
}
