/**
 * (store)/dashboard/page.tsx
 * The customer's own dashboard: what they own, what they have bought, and
 * where to go next.
 *
 * This used to be three figures and two links, one of the figures being
 * "Account status: Active" - which is true of everybody who can see the
 * page, and so tells its reader nothing. A dashboard made of numbers that
 * cannot vary is a decoration of a dashboard.
 *
 * It now shows the two things a customer actually came for - the shelf
 * and the receipts - in the same card-and-table language the staff
 * dashboard uses. Same components, same status colours, so a figure means
 * the same thing wherever it appears.
 *
 * NOTHING HERE IS INVENTED. The reference designs this was modelled on
 * are full of metrics a shop like this does not have: conversion rate,
 * leads, planned income. Borrowing the layout is sensible; borrowing the
 * numbers would mean printing figures nobody can act on.
 */
import { ArrowRight, BookOpen, ShoppingBag, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Sparkline } from '@/components/ui/chart';
import { Stat } from '@/components/ui/stat';
import { getDb } from '@/db';
import { AccountNav } from '@/features/auth/components/account-nav';
import { requireUser } from '@/features/auth/server/session';
import { entitlements } from '@/features/entitlements/server';
import { orders } from '@/features/orders/server';
import { readUserSpendSeries } from '@/features/orders/server/series';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = {
  title: 'Dashboard',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const WINDOW_DAYS = 30;

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

/**
 * How an order's status should look.
 *
 * The same vocabulary the staff side uses: green for settled, amber for
 * in-flight, red for gone wrong. A customer and a member of staff looking
 * at the same order should not have to translate between two colour
 * schemes.
 */
function orderTone(status: string): 'success' | 'warning' | 'danger' {
  if (status === 'paid') return 'success';
  if (status === 'refunded' || status === 'failed') return 'danger';
  return 'warning';
}

function orderWords(status: string): string {
  if (status === 'partially_refunded') return 'Partly refunded';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default async function DashboardPage() {
  const user = await requireUser('/dashboard');
  if (user.role !== 'customer') redirect('/admin/dashboard');

  const [owned, recentOrders, spend] = await Promise.all([
    entitlements().listForUser(user.id),
    orders().listForUserWithItems(user.id, 5),
    readUserSpendSeries(getDb(), user.id, undefined, WINDOW_DAYS),
  ]);

  const spentCents = spend.reduce((sum, point) => sum + point.cents, 0);
  const dailySpend = spend.map((point) => point.cents);
  const orderCount = spend.reduce((sum, point) => sum + point.orders, 0);
  const boughtRecently = orderCount > 0;

  /*
   * Taken from the orders themselves rather than assumed to be USD. A
   * shop that starts selling in a second currency should not quietly
   * relabel somebody's past receipts.
   */
  const currency = recentOrders[0]?.currency ?? 'USD';

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <section className="bg-gradient-brand relative overflow-hidden rounded-[1.75rem] p-6 shadow-lg sm:p-8">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-on-navy-muted text-xs font-semibold tracking-[0.2em] uppercase">
              Customer dashboard
            </p>
            <h1 className="font-display text-on-navy mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Welcome back, {user.name?.split(' ')[0] || 'there'}.
            </h1>
            <p className="text-on-navy-muted mt-2 max-w-xl text-sm">
              Pick up where you left off, explore the catalogue, or manage your
              profile and account details.
            </p>
          </div>
          <Link
            href="/profile"
            className="bg-on-navy/15 text-on-navy inline-flex items-center gap-2 self-start rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-white/20 transition hover:bg-white/20 sm:self-auto"
          >
            <UserRound className="size-4" />
            View profile
          </Link>
        </div>
        <div
          aria-hidden
          className="absolute -right-12 -bottom-24 size-64 rounded-full bg-white/10 blur-2xl"
        />
      </section>

      <AccountNav />

      <section aria-labelledby="overview">
        <h2 id="overview" className="sr-only">
          Your figures
        </h2>

        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="In your library"
            value={String(owned.length)}
            hint={
              owned.length === 0
                ? 'Nothing yet'
                : owned.length === 1
                  ? '1 product you can read'
                  : `${owned.length} products you can read`
            }
          />
          {/*
            Counted from the series, NOT from recentOrders.length.

            That was the first version, and it was wrong in the same way
            the old "Account status: Active" was wrong: the list is capped
            at five, so a customer with twenty-five orders was shown "5"
            under the word "placed". A figure that is really a page size
            is worse than no figure, because it looks like an answer.
          */}
          <Stat
            label={`Orders, last ${WINDOW_DAYS} days`}
            value={String(orderCount)}
            hint={orderCount === 0 ? 'Nothing in this period' : undefined}
          />
          <Stat
            label={`Spent, last ${WINDOW_DAYS} days`}
            value={formatCents(spentCents, currency)}
            hint={boughtRecently ? undefined : 'No purchases in this period'}
            chart={
              boughtRecently ? (
                <Sparkline
                  values={dailySpend}
                  tone="success"
                  label={`What you spent on each of the last ${WINDOW_DAYS} days`}
                />
              ) : undefined
            }
          />
        </div>
      </section>

      <section aria-labelledby="shelf" className="grid gap-5 lg:grid-cols-2">
        {/* The shelf. */}
        <div>
          <div className="mb-3 flex items-end justify-between gap-4">
            <h2
              id="shelf"
              className="text-fg flex items-center gap-2 text-sm font-semibold"
            >
              <BookOpen className="text-accent size-4" aria-hidden="true" />
              Your library
            </h2>
            {owned.length > 0 ? (
              <Link
                href="/profile/library"
                className="text-accent text-sm font-semibold"
              >
                See all <ArrowRight className="ml-1 inline size-4" />
              </Link>
            ) : null}
          </div>

          {owned.length === 0 ? (
            <Card className="p-6">
              <p className="text-fg-muted text-sm">
                Your library is empty. Anything you buy appears here, ready to
                read online or download.
              </p>
              <Link
                href="/shop"
                className="text-accent mt-4 inline-flex text-sm font-semibold"
              >
                Browse the catalogue <ArrowRight className="ml-1 size-4" />
              </Link>
            </Card>
          ) : (
            <Card className="divide-border-default divide-y p-0">
              {owned.slice(0, 5).map((item) => (
                <Link
                  key={item.id}
                  href={`/reader/${item.productSlug}`}
                  className="hover:bg-bg-sunken group flex items-center justify-between gap-4 p-4 transition-colors first:rounded-t-2xl last:rounded-b-2xl"
                >
                  <div className="min-w-0">
                    <p className="text-fg truncate text-sm font-medium">
                      {item.productTitle}
                    </p>
                    <p className="text-fg-subtle mt-0.5 text-xs">
                      Added {when.format(item.createdAt)}
                      {item.endsAt
                        ? ` · access until ${when.format(item.endsAt)}`
                        : ''}
                    </p>
                  </div>
                  <ArrowRight
                    className="text-fg-subtle group-hover:text-accent size-4 shrink-0"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </Card>
          )}
        </div>

        {/* The receipts. */}
        <div>
          <div className="mb-3 flex items-end justify-between gap-4">
            <h2 className="text-fg flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag className="text-accent size-4" aria-hidden="true" />
              Recent orders
            </h2>
            {recentOrders.length > 0 ? (
              <Link
                href="/profile/orders"
                className="text-accent text-sm font-semibold"
              >
                See all <ArrowRight className="ml-1 inline size-4" />
              </Link>
            ) : null}
          </div>

          {recentOrders.length === 0 ? (
            <Card className="p-6">
              <p className="text-fg-muted text-sm">
                You have not placed an order yet. Your receipts will appear
                here.
              </p>
            </Card>
          ) : (
            <Card className="divide-border-default divide-y p-0">
              {recentOrders.map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between gap-4 p-4"
                >
                  <div className="min-w-0">
                    <p className="text-fg truncate text-sm font-medium">
                      {order.items.length === 1
                        ? order.items[0]?.productTitle
                        : `${order.items.length} products`}
                    </p>
                    <p className="text-fg-subtle mt-0.5 text-xs">
                      {when.format(order.createdAt)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-fg text-sm font-semibold">
                      {formatCents(order.totalCents, order.currency)}
                    </p>
                    <Badge tone={orderTone(order.status)}>
                      {orderWords(order.status)}
                    </Badge>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </div>
      </section>
    </main>
  );
}
