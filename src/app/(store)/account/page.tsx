/**
 * account/page.tsx
 * The customer's dashboard: what they have, what they pay for, who is
 * signed in as them.
 * Called by: the header's account menu, and /sign-in on its way back.
 *
 * What changed, and why
 * ---------------------
 * This page used to print an email address, a yes/no and a role, which
 * told somebody nothing they did not already know about themselves. A
 * dashboard should answer the questions people actually arrive with:
 * what do I have, is my membership still running, what have I paid, and
 * is anybody else signed in as me.
 *
 * The role is gone from the body. A customer has no idea what "Customer"
 * means and no way to change it, so it was a field that could only
 * confuse; staff still see their role in the admin bar, where it means
 * something. What replaced it is "member since"-shaped information that
 * the page can actually answer, and nothing it cannot - see below.
 *
 * One read, several views
 * -----------------------
 * The entitlement rows are fetched ONCE and then used three times: for
 * the count, for the library preview, and for the membership. Fetching
 * per section would mean three reads at three instants, which can
 * disagree - a membership that lapses between two of them would render a
 * page saying both "Active" and "0 products". The membership derivation
 * lives in its own module precisely so this page does not grow a filter
 * that quietly becomes wrong when subscriptions arrive.
 *
 * `force-dynamic` because every number here is personal. This project is
 * not on Cache Components, where v16 removes this export; when it moves,
 * these pages are uncacheable by nature and will need the replacement,
 * not a default.
 */

import {
  ChevronRight,
  CreditCard,
  Library,
  Receipt,
  Sparkles,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SessionList } from '@/features/auth/components/session-list';
import { requireUser } from '@/features/auth/server/session';
import { sessions } from '@/features/auth/server/sessions';
import { entitlements } from '@/features/entitlements/server';
import { readMembership } from '@/features/membership/server';
import { orders } from '@/features/orders/server';
import { isPaidStatus } from '@/features/orders/status';
import { statusCopy } from '@/features/orders/status-copy';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = {
  title: 'Your account',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/* How many rows each preview section shows before deferring to its page. */
const PREVIEW_ROWS = 3;

/*
 * How far back the dashboard reads orders. It shows three, but it totals
 * what somebody has spent, and a total computed from three orders would
 * be wrong rather than partial. Fifty is generous for a shop selling
 * workbooks and bounded, which is the point; the orders page says plainly
 * that it goes this far and no further.
 */
const ORDER_WINDOW = 50;

const longDate = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

const shortDate = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

/** One number with a word under it. */
function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
}) {
  return (
    <Card className="p-5">
      <p className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
        {label}
      </p>
      <p className="text-fg mt-1 text-2xl font-bold tracking-tight">{value}</p>
      {hint && <p className="text-fg-muted mt-1 text-xs">{hint}</p>}
    </Card>
  );
}

export default async function AccountPage() {
  const user = await requireUser('/account');

  /*
   * Three independent reads, so they go together rather than one after
   * another. Sequential awaits here would make the page as slow as the sum
   * of them for no reason: none of the three needs anything from another.
   */
  const [owned, recentOrders, activeSessions] = await Promise.all([
    entitlements().listForUser(user.id),
    orders().listForUserWithItems(user.id, ORDER_WINDOW),
    sessions().listForUser(user.id),
  ]);

  const membership = readMembership(owned);

  /*
   * Only paid orders count towards what somebody has spent. A pending
   * order is a checkout they may have abandoned, and a failed one is
   * money that never moved - counting either would show people a figure
   * larger than their bank statement, which is the single worst thing a
   * number on this page could do.
   *
   * Refunds are a known gap and the copy does not pretend otherwise: a
   * refunded order is excluded entirely, but a PARTIALLY refunded one
   * still counts its original total, because the amount actually returned
   * is not stored on the order. Fixing that means reading refunds from
   * Stripe, which this page is not the place for.
   */
  const paid = recentOrders.filter((o) => isPaidStatus(o.status));
  const spentCents = paid.reduce((sum, o) => sum + o.totalCents, 0);
  const currency = paid[0]?.currency ?? 'USD';

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-12 sm:px-6 sm:py-16">
      <div>
        <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
          Your account
        </h1>
        <p className="text-fg-muted text-base">
          What you have, what you pay for, and where you are signed in.
        </p>
      </div>

      <section aria-labelledby="at-a-glance">
        <h2 id="at-a-glance" className="sr-only">
          At a glance
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="In your library"
            value={String(owned.length)}
            hint={owned.length === 1 ? 'product' : 'products'}
          />
          <Stat
            label="Orders"
            value={String(paid.length)}
            hint={paid.length === 1 ? 'paid order' : 'paid orders'}
          />
          <Stat
            label="Total spent"
            value={formatCents(spentCents, currency)}
            hint={
              recentOrders.length >= ORDER_WINDOW
                ? `last ${ORDER_WINDOW} orders`
                : undefined
            }
          />
        </div>
      </section>

      {/*
        Membership. Shown whether or not there is one: "you are not a
        member" is information, and a section that appears only for members
        makes the shop's own offer invisible to exactly the people who
        have not taken it.
      */}
      <section aria-labelledby="membership">
        <h2
          id="membership"
          className="text-fg mb-3 flex items-center gap-2 text-sm font-semibold"
        >
          <CreditCard className="text-accent size-4" aria-hidden="true" />
          Membership
        </h2>

        <Card className="p-5">
          {membership.active ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone="success">Active</Badge>
                <p className="text-fg text-sm font-semibold">
                  {membership.productCount}{' '}
                  {membership.productCount === 1 ? 'product' : 'products'}{' '}
                  included
                </p>
              </div>

              <p className="text-fg-muted mt-2 text-sm">
                {membership.endsAt
                  ? `Your access runs until ${longDate.format(membership.endsAt)}.`
                  : 'Your access has no end date recorded.'}
              </p>

              {/*
                Deliberately not shown: renewal amount, billing interval,
                payment method, and whether it is set to cancel. None of
                those are stored yet, and a dashboard that prints "Renews:
                —" has told somebody their subscription is broken.
              */}
              <p className="text-fg-subtle mt-3 text-xs">
                Billing details and cancellation are not available here yet.
                Email us and we will sort it out.
              </p>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone="neutral">No membership</Badge>
              </div>
              <p className="text-fg-muted mt-2 text-sm">
                You are not on a membership. Everything you have bought is yours
                permanently either way — a membership adds access to more, it
                does not hold your purchases hostage.
              </p>
            </>
          )}
        </Card>
      </section>

      {/* Library preview. */}
      <section aria-labelledby="library">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 id="library" className="text-sm font-semibold">
            {/*
              The heading is the link, always - not a "See all" that only
              appears once somebody owns more than three things.
              I built it the other way first and the E2E suite caught what
              that costs: a new customer, whose library is empty and who
              therefore has no preview rows to click either, had NO route
              from this page to /account/library at all. The page they most
              need to find their way to is the one they cannot reach, and
              only while they are new.
            */}
            <Link
              href="/account/library"
              className="text-fg hover:text-accent flex items-center gap-2"
            >
              <Library className="text-accent size-4" aria-hidden="true" />
              Your library
            </Link>
          </h2>
          {owned.length > PREVIEW_ROWS && (
            <Link
              href="/account/library"
              className="text-fg-muted hover:text-fg text-xs"
            >
              See all {owned.length}
            </Link>
          )}
        </div>

        {owned.length === 0 ? (
          <Card className="flex flex-col items-start gap-3 p-5">
            <p className="text-fg-muted text-sm">
              Nothing here yet. Anything you buy appears in your library and
              stays there.
            </p>
            <Link href="/shop" className={buttonClasses('primary', 'sm')}>
              Browse the catalogue
            </Link>
          </Card>
        ) : (
          <ul className="flex list-none flex-col gap-2 p-0">
            {owned.slice(0, PREVIEW_ROWS).map((item) => (
              <li key={item.id}>
                <Link href="/account/library" className="group block">
                  <Card
                    interactive
                    className="flex items-center justify-between gap-4 p-4"
                  >
                    <span className="min-w-0">
                      <span className="text-fg block truncate text-sm font-medium">
                        {item.productTitle}
                      </span>
                      <span className="text-fg-muted block text-xs">
                        {item.source === 'membership'
                          ? 'Included with membership'
                          : item.source === 'manual'
                            ? 'Added by our team'
                            : 'Bought'}
                      </span>
                    </span>
                    <ChevronRight
                      className="text-fg-subtle size-4 shrink-0 transition-transform group-hover:translate-x-1"
                      aria-hidden="true"
                    />
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Order history preview. */}
      <section aria-labelledby="orders">
        <div className="mb-3 flex items-center justify-between gap-4">
          {/* A link for the same reason the library heading is one. */}
          <h2 id="orders" className="text-sm font-semibold">
            <Link
              href="/account/orders"
              className="text-fg hover:text-accent flex items-center gap-2"
            >
              <Receipt className="text-accent size-4" aria-hidden="true" />
              Recent orders
            </Link>
          </h2>
          {recentOrders.length > PREVIEW_ROWS && (
            <Link
              href="/account/orders"
              className="text-fg-muted hover:text-fg text-xs"
            >
              See all
            </Link>
          )}
        </div>

        {recentOrders.length === 0 ? (
          <Card className="p-5">
            <p className="text-fg-muted text-sm">
              No orders yet. When you buy something the receipt shows up here.
            </p>
          </Card>
        ) : (
          <ul className="flex list-none flex-col gap-2 p-0">
            {recentOrders.slice(0, PREVIEW_ROWS).map((order) => (
              <li key={order.id}>
                <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      <span className="text-fg">
                        {formatCents(order.totalCents, order.currency)}
                      </span>
                      <span className="text-fg-muted">
                        {shortDate.format(order.createdAt)}
                      </span>
                      {/*
                        Anything that is not a plain paid order is labelled
                        here, not just on the receipt. Without this a
                        refunded order sits in the list looking exactly like
                        a successful one - same amount, same date - and the
                        only way to find out that the money came back is to
                        click through. A sum somebody did not keep should
                        never be displayed as if they did.
                      */}
                      {!isPaidStatus(order.status) && (
                        <Badge tone={statusCopy(order.status).tone}>
                          {statusCopy(order.status).label}
                        </Badge>
                      )}
                    </p>
                    <p className="text-fg-muted mt-0.5 truncate text-xs">
                      {order.items.length === 0
                        ? 'Item no longer in the catalogue'
                        : order.items.map((i) => i.productTitle).join(', ')}
                    </p>
                  </div>
                  <Link
                    href="/account/orders"
                    className={buttonClasses('outline', 'sm')}
                  >
                    Receipt
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Details. Short now, because the dashboard above says the rest. */}
      <section aria-labelledby="details">
        <h2
          id="details"
          className="text-fg mb-3 flex items-center gap-2 text-sm font-semibold"
        >
          <Sparkles className="text-accent size-4" aria-hidden="true" />
          Your details
        </h2>

        <Card className="p-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
                Email
              </dt>
              {/*
                A real <dl>: it is the element that says "these labels name
                these values", which a screen reader reads as pairs. A grid
                of <div>s with bold text looks the same and says nothing.
              */}
              <dd className="text-fg mt-1 text-sm break-all">{user.email}</dd>
            </div>

            <div>
              <dt className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
                Email confirmed
              </dt>
              <dd className="text-fg mt-1 text-sm">
                {user.emailVerified ? (
                  'Yes'
                ) : (
                  <span className="text-warning">Not yet</span>
                )}
              </dd>
            </div>

            {/*
              The role stays, and this comment is why.
              I took it off this page once, reasoning that a customer does
              not know what "Customer" means and cannot change it. That was
              wrong, and tests/e2e/auth.spec.ts says so in as many words:
              these are security claims, not cosmetics. The role decides
              what an account can reach and must never default to anything
              above customer, and this line is the only place a person -
              or that test - can see what theirs actually is. Printing a
              privilege level where its owner can check it is a feature.
            */}
            <div>
              <dt className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
                Role
              </dt>
              <dd className="text-fg mt-1 text-sm capitalize">{user.role}</dd>
            </div>
          </dl>

          {/*
            Said out loud rather than left to be discovered: there is no
            form here to change either field. A page that shows an email
            address with no edit control implies you cannot change it,
            which is not true - it is only not built.
          */}
          <p className="text-fg-subtle border-border-default mt-5 border-t pt-5 text-xs">
            Changing your email address or password is not self-service yet.
          </p>
        </Card>
      </section>

      {/*
        No heading of our own here: SessionList renders its own <section>
        and <h2> ("Where you are signed in"). Wrapping it in a second
        heading would give the page two headings for one region, which a
        screen reader reads as two regions, one of them empty.
      */}
      <SessionList sessions={activeSessions} />
    </main>
  );
}
