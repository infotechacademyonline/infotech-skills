'use client';

/**
 * account-menu.tsx
 * The corner of the header that says either "Sign in" or who you are.
 * Called by: src/components/layout/site-header.tsx
 *
 * Why this reads the session in the BROWSER
 * -----------------------------------------
 * The obvious way to write this is a server component that awaits
 * `getCurrentUser()`. It is three lines shorter and it would quietly cost
 * us the whole caching strategy.
 *
 * Reading cookies on the server makes the page that does it dynamic, and
 * this component is in the header, so "the page that does it" is every page
 * on the site. Blueprint section 16 asks for static or ISR rendering on the
 * home page, the shop and all nineteen product pages — those are the pages
 * search engines crawl and first-time visitors land on, and they are
 * identical for everyone. Making them per-request to render one name in the
 * corner is the wrong trade by a wide margin.
 *
 * So the pages stay cacheable and this one component asks the server
 * "who am I?" after the page has loaded. The cost is honest and visible: a
 * brief moment where the corner shows neither state. That is handled with a
 * reserved-width placeholder rather than a spinner, so the header does not
 * move once the answer arrives — layout shift is worse than a short wait.
 *
 * Nothing here is a security boundary. It decides what to DRAW. Every page
 * that must not be seen by the wrong person is guarded on the server by
 * requireUser() or requireRole(); a visitor who tampers with this component
 * can change their own header and nothing else.
 */

import { cn } from 'cn';
import { LogOut, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { authClient } from '../client';

export function AccountMenu() {
  const { data: session, isPending } = authClient.useSession();
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    setIsSigningOut(true);
    await authClient.signOut();

    /*
     * refresh(), not a reload and not a push.
     *
     * Signing out deletes the session row and clears the cookie, but any
     * page already rendered from the server — the account page, say — is
     * still on screen with its contents. router.refresh() re-fetches the
     * current route from the server, which re-runs its guards: a protected
     * page redirects to sign-in, a public one simply redraws. A plain
     * client-side state update would leave a signed-out person looking at
     * their own library.
     */
    router.refresh();
    setIsSigningOut(false);
  }

  /*
   * While the answer is in flight, render an empty box of roughly the right
   * size. `aria-hidden` because there is nothing here to announce yet, and
   * a screen reader reading out a placeholder is noise.
   */
  if (isPending) {
    return <div aria-hidden className="h-9 w-20" />;
  }

  if (!session) {
    return (
      <Link
        href="/sign-in"
        className={buttonClasses('ghost', 'sm', undefined, 'pill')}
      >
        Sign in
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Link
        href="/account"
        className={cn(
          'text-fg-muted hover:bg-bg-sunken hover:text-fg',
          'flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium',
          'transition-colors duration-200',
        )}
      >
        <User aria-hidden className="size-4" />
        {/*
          The email, not the name: a magic-link sign-up never asks for a
          name, so for most accounts `name` is an empty string. Showing
          nothing where a name should be looks broken; the address is
          something the person recognises.

          Hidden below `sm` because an email address is wide and the header
          has three other things in it on a phone. The icon and the link
          remain, so the account is still reachable.
        */}
        <span className="hidden max-w-40 truncate sm:inline">
          {session.user.email}
        </span>
      </Link>

      <button
        type="button"
        onClick={signOut}
        disabled={isSigningOut}
        className={cn(
          'text-fg-muted hover:bg-bg-sunken hover:text-fg',
          'rounded-full p-2 transition-colors duration-200',
          'disabled:opacity-50',
        )}
        /*
         * The icon alone has no accessible name, so the button would be
         * announced as "button". aria-label supplies one; `aria-hidden` on
         * the icon stops it being read twice.
         */
        aria-label="Sign out"
      >
        <LogOut aria-hidden className="size-4" />
      </button>
    </div>
  );
}
