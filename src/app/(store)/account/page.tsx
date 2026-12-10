/**
 * account/page.tsx
 * Where a magic link lands you: proof that you are signed in, what the
 * server thinks you are, and where else you are signed in.
 * Called by: the magic-link callback, and the header's account menu.
 *
 * This is the first protected page in the app, so it is worth reading as a
 * pattern rather than as a feature. The guard is one line, it is the FIRST
 * line, and it returns the user — so there is no branch below it in which
 * `user` might be null and no way to render the page without having passed
 * it. A check that returns a boolean invites `if (!ok) return null`, and
 * the day somebody forgets the `return` is the day the page leaks.
 *
 * The library moved to /account/library in step 2.4, now that entitlements
 * exist to list. Orders are NOT here, and that is not an oversight: there
 * is no orders table yet, because an order is created by Stripe checkout
 * and that is phase 3. A page listing an empty table we had invented early
 * would be scaffolding pretending to be a feature.
 */

import { ChevronRight, Library, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { canUseAdminPanel } from '@/features/auth';
import { SessionList } from '@/features/auth/components/session-list';
import { requireUser } from '@/features/auth/server/session';
import { sessions } from '@/features/auth/server/sessions';

export const metadata: Metadata = {
  title: 'Your account',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const user = await requireUser('/account');
  const activeSessions = await sessions().listForUser(user.id);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-12 sm:px-6 sm:py-16">
      <div>
        <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
          Your account
        </h1>
        <p className="text-fg-muted text-base">
          Your details, your library, and the devices you are signed in on.
        </p>
      </div>

      {/* A way into the library, rather than a sentence about it. */}
      <Link
        href="/account/library"
        className="group focus-visible:ring-accent rounded-lg focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <Card
          interactive
          className="flex items-center justify-between gap-4 p-5"
        >
          <span className="flex items-center gap-3">
            <span className="bg-accent-subtle text-accent grid size-9 place-items-center rounded-md">
              <Library className="size-4" aria-hidden="true" />
            </span>
            <span>
              <span className="text-fg block text-sm font-semibold">
                Your library
              </span>
              <span className="text-fg-muted block text-xs">
                Everything you have access to
              </span>
            </span>
          </span>
          <ChevronRight
            className="text-fg-subtle size-4 transition-transform group-hover:translate-x-1"
            aria-hidden="true"
          />
        </Card>
      </Link>

      <Card className="p-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
              Email
            </dt>
            {/*
              Not a definition list for visual reasons: <dl> is the element
              that says "these labels name these values", which a screen
              reader reads as pairs. A grid of <div>s with bold text looks
              the same and says nothing.
            */}
            <dd className="text-fg mt-1 text-sm break-all">{user.email}</dd>
          </div>

          <div>
            <dt className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
              Email confirmed
            </dt>
            <dd className="text-fg mt-1 text-sm">
              {/*
                Always "Yes" for an account created by a magic link: using
                the link IS the confirmation, which is half the reason the
                blueprint routes the free-workbook form through one. It
                will not always be — a Google sign-in or an admin-created
                account can arrive unverified — so the page reads the
                field rather than asserting it.
              */}
              {user.emailVerified ? 'Yes' : 'Not yet'}
            </dd>
          </div>

          <div>
            <dt className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
              Role
            </dt>
            <dd className="text-fg mt-1 text-sm capitalize">{user.role}</dd>
          </div>
        </dl>

        {canUseAdminPanel(user.role) && (
          <p className="text-fg-muted border-border-default mt-6 flex items-center gap-2 border-t pt-6 text-sm">
            <ShieldCheck aria-hidden className="text-accent size-4" />
            This account can reach the admin panel, which arrives in phase 5.
          </p>
        )}
      </Card>

      <SessionList sessions={activeSessions} />
    </main>
  );
}
