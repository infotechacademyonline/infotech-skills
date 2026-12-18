import { ArrowRight, RefreshCw } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { requireUser } from '@/features/auth/server/session';
import { BuyerLibraryCard } from '@/features/buyer/components/buyer-book-card';
import { BuyerLibraryHero } from '@/features/buyer/components/buyer-page-header';
import { entitlements } from '@/features/entitlements/server';
import { readMembership } from '@/features/membership/server';
import { orders } from '@/features/orders/server';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = {
  title: 'My Library',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

function orderStatus(status: string): 'success' | 'warning' | 'danger' {
  if (status === 'paid') return 'success';
  if (status === 'failed' || status === 'refunded') return 'danger';
  return 'warning';
}

export default async function DashboardPage() {
  const user = await requireUser('/dashboard');
  if (user.role !== 'customer') redirect('/admin/dashboard');

  const [owned, recentOrders] = await Promise.all([
    entitlements().listForUser(user.id),
    orders().listForUserWithItems(user.id, 5),
  ]);
  const membership = readMembership(owned);
  const paidOrders = recentOrders.filter(
    (order) => order.status === 'paid' || order.status === 'partially_refunded',
  );
  const totalSpent = paidOrders.reduce(
    (sum, order) => sum + order.totalCents,
    0,
  );
  const currency = paidOrders[0]?.currency ?? 'USD';
  const continueItem = owned[0]
    ? { slug: owned[0].productSlug, title: owned[0].productTitle }
    : null;

  return (
    <main className="bg-bg-sunken min-h-full">
      <BuyerLibraryHero
        firstName={user.name?.split(' ')[0] || 'there'}
        continueItem={continueItem}
        membershipActive={membership.active}
      />

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-8 sm:px-6 sm:py-10">
        <section
          aria-label="Library summary"
          className="grid gap-4 md:grid-cols-3"
        >
          <div className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <p className="text-fg-muted text-sm">Yours to keep</p>
            <p className="font-display mt-2 text-3xl font-extrabold">
              {owned.length}
            </p>
            <p className="text-fg-muted text-sm">
              {owned.length === 1 ? 'product' : 'products'}
            </p>
          </div>
          <div className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <p className="text-fg-muted text-sm">Read with membership</p>
            <p className="font-display mt-2 text-3xl font-extrabold">
              {membership.active
                ? `All ${membership.productCount}`
                : 'Not active'}
            </p>
            <p className="text-fg-muted text-sm">Online access</p>
          </div>
          <div className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <p className="text-fg-muted text-sm">Total spent</p>
            <p className="font-display text-accent mt-2 text-3xl font-extrabold">
              {formatCents(totalSpent, currency)}
            </p>
            <p className="text-fg-muted text-sm">Across paid orders</p>
          </div>
        </section>

        <section className="border-border-default bg-bg-raised flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 shadow-sm sm:p-5">
          <div className="flex items-center gap-3">
            <span className="bg-success/10 text-success grid size-10 place-items-center rounded-xl">
              <RefreshCw className="size-5" aria-hidden />
            </span>
            <p className="text-fg text-sm">
              <strong>Your library is always up to date.</strong> New versions
              appear here as soon as they are published.
            </p>
          </div>
          <Link href="/shop" className="text-accent text-sm font-semibold">
            Explore the shop{' '}
            <ArrowRight className="ml-1 inline size-4" aria-hidden />
          </Link>
        </section>

        <section aria-labelledby="library-heading">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
                Your shelf
              </p>
              <h2
                id="library-heading"
                className="font-display mt-1 text-2xl font-bold"
              >
                My Library
              </h2>
            </div>
            <p className="text-fg-muted text-sm">
              Members read online · Buy to download and print
            </p>
          </div>

          {owned.length === 0 ? (
            <div className="border-border-default bg-bg-raised rounded-3xl border p-8 text-center shadow-sm">
              <h3 className="font-display text-xl font-bold">
                Your library is waiting for its first title.
              </h3>
              <p className="text-fg-muted mx-auto mt-2 max-w-lg text-sm">
                Browse practical playbooks, courses and file packs, then come
                back here whenever you need them.
              </p>
              <Link
                href="/shop"
                className="bg-accent text-fg-on-accent shadow-accent mt-5 inline-flex rounded-xl px-5 py-3 text-sm font-semibold"
              >
                Browse the catalogue
              </Link>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {owned.slice(0, 7).map((item) => (
                <BuyerLibraryCard
                  key={item.id}
                  slug={item.productSlug}
                  title={item.productTitle}
                  state={item.source === 'membership' ? 'membership' : 'owned'}
                  meta={
                    item.source === 'membership'
                      ? 'Included with membership'
                      : 'Your copy · ready to use'
                  }
                  readHref={`/reader/${item.productSlug}`}
                  {...(item.access === 'download'
                    ? { downloadHref: `/api/download/${item.productSlug}` }
                    : {})}
                />
              ))}
              <article className="border-border-default bg-bg-raised flex min-h-[22rem] flex-col justify-between rounded-3xl border border-dashed p-6 shadow-sm sm:col-span-2 xl:col-span-1">
                <div>
                  <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
                    Keep learning
                  </p>
                  <h3 className="font-display mt-2 text-xl font-bold">
                    Find your next resource
                  </h3>
                  <p className="text-fg-muted mt-2 text-sm">
                    Explore playbooks, courses, bundles and practical file
                    packs.
                  </p>
                </div>
                <Link
                  href="/shop"
                  className="text-accent text-sm font-semibold"
                >
                  Browse the catalogue{' '}
                  <ArrowRight className="ml-1 inline size-4" aria-hidden />
                </Link>
              </article>
            </div>
          )}
          {owned.length > 7 && (
            <div className="mt-6 text-center">
              <Link
                href="/profile/library"
                className="border-border-default bg-bg-raised inline-flex rounded-xl border px-5 py-3 text-sm font-semibold shadow-sm"
              >
                Show all {owned.length} products
              </Link>
            </div>
          )}
        </section>

        <section
          aria-labelledby="orders-heading"
          className="grid gap-5 lg:grid-cols-[1.25fr_0.75fr]"
        >
          <div>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
                  Your activity
                </p>
                <h2
                  id="orders-heading"
                  className="font-display mt-1 text-2xl font-bold"
                >
                  Recent orders
                </h2>
              </div>
              <Link
                href="/profile/orders"
                className="text-accent text-sm font-semibold"
              >
                View all{' '}
                <ArrowRight className="ml-1 inline size-4" aria-hidden />
              </Link>
            </div>
            <div className="border-border-default bg-bg-raised divide-border-default divide-y rounded-2xl border shadow-sm">
              {recentOrders.length === 0 ? (
                <p className="text-fg-muted p-6 text-sm">
                  Your receipts will appear here after your first purchase.
                </p>
              ) : (
                recentOrders.map((order) => (
                  <div
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="min-w-0">
                      <p className="text-fg truncate text-sm font-semibold">
                        {order.items.length === 1
                          ? order.items[0]?.productTitle
                          : `${order.items.length} products`}
                      </p>
                      <p className="text-fg-muted mt-1 text-xs">
                        {dateFormatter.format(order.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-fg text-sm font-semibold">
                        {formatCents(order.totalCents, order.currency)}
                      </p>
                      <Badge tone={orderStatus(order.status)}>
                        {order.status.replace('_', ' ')}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="bg-navy-900 text-on-navy rounded-3xl p-6 shadow-lg">
            <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
              Your membership
            </p>
            <h2 className="font-display mt-2 text-2xl font-bold">
              {membership.active
                ? 'Keep reading with membership'
                : 'Read every product online'}
            </h2>
            <p className="text-on-navy-muted mt-2 text-sm">
              {membership.active
                ? 'Your membership unlocks online reading across the catalogue.'
                : 'Join the membership when you want unlimited online reading and member pricing.'}
            </p>
            <Link
              href={membership.active ? '/profile/membership' : '/pricing'}
              className="text-navy-900 mt-5 inline-flex rounded-xl bg-white px-4 py-2.5 text-sm font-semibold"
            >
              {membership.active ? 'Manage membership' : 'See membership'}{' '}
              <ArrowRight className="ml-2 size-4" aria-hidden />
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
