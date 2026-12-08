'use client';

/**
 * sign-out-here-button.tsx
 * Ends the session you are using right now, from the sessions list.
 * Called by: session-list.tsx, for the row marked "This device".
 *
 * Why this one row does NOT use the Server Action
 * -----------------------------------------------
 * Ending somebody else's session is purely a server concern: a row
 * changes, the list redraws, nothing about THIS browser is different.
 * Ending your own is not. The site header is a client component reading
 * `authClient.useSession()`, which keeps its own cached copy of who you
 * are, and the server has no way to reach into that cache.
 *
 * So the Server Action version left the person on the sign-in page with a
 * header still cheerfully showing their email - signed out and signed in
 * at the same time. An end-to-end test caught it, which is exactly the
 * class of bug only a real browser finds: every individual piece was
 * working.
 *
 * `authClient.signOut()` clears that client store, and `router.refresh()`
 * re-runs the current route on the server so a protected page redirects
 * rather than sitting there fully rendered. It is the same pair the
 * header's own sign-out button uses, deliberately: two ways to sign out
 * that behave differently is a bug waiting to be reported.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { authClient } from '../client';

export function SignOutHereButton() {
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    setIsSigningOut(true);
    await authClient.signOut();
    router.refresh();
    setIsSigningOut(false);
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={isSigningOut}
      /*
       * "End this session", not "Sign out here". The header's button is
       * already named "Sign out", and an accessible name that contains
       * another control's name makes the two ambiguous - to assistive
       * technology, to anyone saying "click sign out", and to any test
       * looking one up by name. This wording also matches the "End
       * session" buttons on the rows beside it.
       */
      className={buttonClasses(
        'ghost',
        'sm',
        'disabled:cursor-not-allowed disabled:opacity-60',
      )}
    >
      {isSigningOut ? 'Ending…' : 'End this session'}
    </button>
  );
}
