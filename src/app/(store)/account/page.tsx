/**
 * account/page.tsx
 * Where a magic link lands you: proof that you are signed in, and what the
 * server thinks you are.
 * Called by: the magic-link callback, and the header's account menu.
 *
 * This is the first protected page in the app, so it is worth reading as a
 * pattern rather than as a feature. The guard is one line, it is the FIRST
 * line, and it returns the user — so there is no branch below it in which
 * `user` might be null and no way to render the page without having passed
 * it. A check that returns a boolean invites `if (!ok) return null`, and
 * the day somebody forgets the `return` is the day the page leaks.
 *
 * `/account/library`, orders and the membership panel are phase 3 and 4
 * work: a library listing needs entitlements, and entitlements need
 * Stripe. What is here now is the half that does not depend on them.
 */

import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';
import { canUseAdminPanel } from '@/features/auth';
import { requireUser } from '@/features/auth/server/session';

export const metadata: Metadata = {
  title: 'Your account',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const user = await requireUser('/account');

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        Your account
      </h1>
      <p className="text-fg-muted mb-8 text-base">
        You are signed in. Your workbook library appears here once you own
        something.
      </p>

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
    </div>
  );
}
