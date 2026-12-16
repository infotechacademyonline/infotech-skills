'use client';

/**
 * google-button.tsx
 * "Continue with Google", on the sign-in and sign-up pages.
 * Called by: sign-in-form.tsx, sign-up-form.tsx
 *
 * ── Why this navigates away and the other buttons do not ───────────────
 *
 * Every other form in this feature submits, waits, and renders the answer
 * in place. This one hands the browser to Google. `signIn.social` asks our
 * server for an authorization URL and then sets `window.location` to it,
 * so there is no "success" state to render — if it works, this page is
 * gone.
 *
 * That changes what the pending state is FOR. It is not covering a round
 * trip of a few hundred milliseconds; it is covering the gap before a
 * full-page navigation starts, during which the button is still clickable
 * and a second click would start a second OAuth flow with a second state
 * cookie. The first flow's cookie is overwritten, so the first redirect
 * back from Google then fails its state check — which presents as "I
 * clicked twice and now it says the link is invalid". Hence `disabled`.
 *
 * ── Why there is no Google logo ────────────────────────────────────────
 *
 * Google's branding guidelines are specific about the mark's colours,
 * proportions and clear space, and shipping a hand-drawn approximation is
 * both a trademark problem and worse-looking than text. A real
 * implementation downloads their asset; until then this is honest about
 * being a plain button.
 */

import { useState } from 'react';
import { authClient } from '../client';
import { FormError } from './fields';

export function GoogleButton({
  /** Where to land after Google sends the browser back to us. */
  callbackURL = '/dashboard',
  errorCallbackURL = '/sign-in',
  label = 'Continue with Google',
}: {
  callbackURL?: string;
  errorCallbackURL?: string;
  label?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);

  async function start() {
    setFailed(false);
    setWorking(true);

    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL,

      /*
       * Where Google sends somebody whose sign-in did not complete —
       * because they pressed cancel on the consent screen, or because the
       * state check failed. Without it they land on the success callback
       * with an `?error=` nobody reads, which for /account means bouncing
       * off the auth guard to a sign-in page that has forgotten why.
       *
       * The sign-in page already renders a message for `?error=`, added
       * for dead magic links. Same page, same wording, because "that did
       * not work, try again" is the whole of the useful advice.
       */
      errorCallbackURL,
    });

    /*
     * Only reached when the redirect did NOT happen — our own server
     * refused to produce an authorization URL. On success the browser is
     * already on its way to Google and this component is unmounted, so
     * there is nothing to re-enable.
     */
    if (error) {
      setFailed(true);
      setWorking(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={start}
        disabled={working}
        className="border-border-default bg-bg text-fg hover:bg-bg-raised focus-visible:border-ring focus-visible:ring-ring/50 flex h-11 w-full items-center justify-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 disabled:opacity-50"
      >
        {working ? 'Taking you to Google…' : label}
      </button>

      {failed && (
        <FormError id="google-error">
          We could not start Google sign-in just now. Please try again, or use
          your email address instead.
        </FormError>
      )}
    </div>
  );
}

/**
 * The "or" rule between Google and the email form.
 *
 * `aria-hidden` on the whole thing, and that is the point of giving it its
 * own component. It is a visual separator: a screen reader announcing
 * "or" between two labelled controls adds a word and no information,
 * because the controls already say what they do.
 */
export function OrDivider() {
  return (
    <div aria-hidden className="flex items-center gap-3">
      <span className="bg-border-default h-px flex-1" />
      <span className="text-fg-subtle text-xs">or</span>
      <span className="bg-border-default h-px flex-1" />
    </div>
  );
}
