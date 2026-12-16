/**
 * account/orders/page.tsx
 * Every order this person has placed, with what was in it.
 * Called by: the account dashboard.
 *
 * Why this is a read of ORDERS, where the library is a read of
 * ENTITLEMENTS
 * ------------------------------------------------------------------
 * The library page says so from the other side, and the pair is worth
 * stating once in each: an order is a thing that HAPPENED, and an
 * entitlement is a permission that is TRUE NOW. A refunded workbook
 * belongs on this page for good, because the purchase really did occur and
 * the money really did move both ways; it must be absent from the library,
 * because access has gone. Building either page from the other's table
 * produces a shop that either forgets a refund happened or keeps handing
 * out a refunded file.
 *
 * So a refunded order appears here, clearly marked, and that is correct.
 *
 * The totals are shown as stored, not recomputed. An order row keeps the
 * subtotal, discount, tax and total it was CHARGED with, and so does the
 * currency. Recomputing any of them from today's prices would quietly
 * rewrite history the first time a price changes, and a receipt that
 * disagrees with somebody's bank statement is worse than no receipt.
 */

import { Receipt } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireUser } from '@/features/auth/server/session';
import { orders } from '@/features/orders/server';
import { statusCopy } from '@/features/orders/status-copy';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = {
  title: 'Your orders',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/*
 * The page is bounded and says so in the copy. Paging is not built, and an
 * unbounded read would be a page that gets slower every year; a limit
 * nobody is told about is a page that silently loses somebody's oldest
 * receipt. Of the three, a stated limit is the honest one.
 */
const MAX_ORDERS = 50;

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

export default async function OrdersPage() {
  const user = await requireUser('/profile/orders');
  const history = await orders().listForUserWithItems(user.id, MAX_ORDERS);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        Your orders
      </h1>
      <p className="text-fg-muted mb-8 text-base">
        {history.length === 0
          ? 'Nothing yet. Receipts for anything you buy show up here.'
          : 'Every order, with what was in it and what it cost.'}
      </p>

      {history.length === 0 ? (
        <Card className="flex flex-col items-start gap-4 p-8">
          <span className="bg-accent-subtle text-accent grid size-11 place-items-center rounded-md">
            <Receipt className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-fg font-semibold">No orders</p>
            <p className="text-fg-muted mt-1 text-sm">
              When you buy something it appears here with its receipt, and in
              your library to read or download.
            </p>
          </div>
          <Link href="/shop" className={buttonClasses('primary', 'default')}>
            Browse the catalogue
          </Link>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-4 p-0">
          {history.map((order) => {
            const status = statusCopy(order.status);

            /*
             * The breakdown is only drawn when it says something. On an
             * order with no discount and no tax, subtotal equals total, and
             * three lines repeating one number is noise that makes the
             * receipt harder to read, not more transparent.
             */
            const hasBreakdown = order.discountCents > 0 || order.taxCents > 0;

            return (
              <li key={order.id}>
                <Card className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-fg text-base font-semibold">
                        {formatCents(order.totalCents, order.currency)}
                      </p>
                      <p className="text-fg-muted mt-0.5 text-xs">
                        {when.format(order.createdAt)}
                      </p>
                    </div>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>

                  {order.items.length === 0 ? (
                    <p className="text-fg-muted mt-4 text-sm">
                      The item on this order is no longer in the catalogue.
                    </p>
                  ) : (
                    <ul className="border-border-default mt-4 flex list-none flex-col gap-2 border-t p-0 pt-4">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-baseline justify-between gap-2"
                        >
                          <Link
                            href={`/products/${item.productSlug}`}
                            className="text-fg hover:text-accent min-w-0 text-sm"
                          >
                            {item.productTitle}
                            {item.quantity > 1 && (
                              <span className="text-fg-muted">
                                {' '}
                                × {item.quantity}
                              </span>
                            )}
                          </Link>
                          <span className="text-fg-muted shrink-0 text-sm">
                            {formatCents(
                              item.unitAmountCents * item.quantity,
                              order.currency,
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {hasBreakdown && (
                    <dl className="border-border-default mt-4 flex flex-col gap-1 border-t pt-4 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-fg-muted">Subtotal</dt>
                        <dd className="text-fg-muted">
                          {formatCents(order.subtotalCents, order.currency)}
                        </dd>
                      </div>
                      {order.discountCents > 0 && (
                        <div className="flex justify-between">
                          <dt className="text-fg-muted">Discount</dt>
                          <dd className="text-success">
                            −{formatCents(order.discountCents, order.currency)}
                          </dd>
                        </div>
                      )}
                      {order.taxCents > 0 && (
                        <div className="flex justify-between">
                          <dt className="text-fg-muted">Tax</dt>
                          <dd className="text-fg-muted">
                            {formatCents(order.taxCents, order.currency)}
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}

                  {order.status === 'refunded' && (
                    <p className="text-fg-subtle mt-4 text-xs">
                      This order was refunded, so it is no longer in your
                      library.
                    </p>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {history.length >= MAX_ORDERS && (
        <p className="text-fg-subtle mt-6 text-xs">
          Showing your {MAX_ORDERS} most recent orders. Email us if you need an
          older receipt.
        </p>
      )}

      <p className="text-fg-subtle mt-6 text-xs">
        <Link href="/profile" className="hover:text-fg underline">
          Back to your profile
        </Link>
      </p>
    </main>
  );
}
