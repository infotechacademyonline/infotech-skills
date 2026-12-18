/**
 * (admin)/admin/orders/page.tsx
 * Every order, and the one somebody has opened.
 *
 * The page staff reach for when a customer says "I paid and got
 * nothing", so the two things it must make obvious are what the payment
 * did and whether access is live.
 */

import { Receipt } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Avatar, displayNameOf } from '@/components/ui/avatar';
import { getDb } from '@/db';
import { OrderPanel } from '@/features/admin/components/order-panel';
import {
  EmptyState,
  FilterTabs,
  PageHead,
  Pager,
  PageStat,
  StatRow,
} from '@/features/admin/components/page-chrome';
import { canRefund } from '@/features/admin/roles';
import { requireStaff } from '@/features/admin/server/guard';
import {
  type OrderView,
  readOrderDetail,
  readOrderSummary,
  readOrders,
  readOrderViewCounts,
} from '@/features/admin/server/order-board';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 12;
const WINDOW_DAYS = 30;
const ZONE = 'Africa/Lagos';

const VIEWS: Record<OrderView, string> = {
  all: 'All',
  paid: 'Paid',
  failed: 'Failed',
  free: 'Free',
  refunded: 'Refunded',
};

function isView(value: unknown): value is OrderView {
  return typeof value === 'string' && value in VIEWS;
}

const TONE: Record<string, string> = {
  paid: 'bg-success/15 text-success',
  pending: 'bg-warning/15 text-warning',
  failed: 'bg-danger/15 text-danger',
  refunded: 'bg-danger/15 text-danger',
  partially_refunded: 'bg-warning/15 text-warning',
};

const WORDS: Record<string, string> = {
  paid: 'Paid',
  pending: 'Pending',
  failed: 'Failed',
  refunded: 'Refunded',
  partially_refunded: 'Part refund',
};

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: (currency || 'USD').toUpperCase(),
  }).format(cents / 100);
}

function when(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: ZONE,
  }).format(date);
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();

  const params = await searchParams;
  const view: OrderView = isView(params.view) ? params.view : 'all';
  const query = typeof params.q === 'string' ? params.q : '';
  const page = Math.max(1, Number(params.page) || 1);
  const openNumber = Number(params.order) || null;

  const db = getDb();
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);

  const [summary, counts, listed, open] = await Promise.all([
    readOrderSummary(db, since),
    readOrderViewCounts(db),
    readOrders(db, {
      view,
      query,
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
    }),
    openNumber ? readOrderDetail(db, openNumber) : Promise.resolve(null),
  ]);

  function href(changes: Record<string, string | number | null>): string {
    const merged: Record<string, string | number | null> = {
      view: view === 'all' ? null : view,
      q: query || null,
      order: openNumber,
      page: page > 1 ? page : null,
      ...changes,
    };

    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value === null || value === '' || value === undefined) continue;
      if (key === 'page' && Number(value) <= 1) continue;
      next.set(key, String(value));
    }

    const search = next.toString();
    return search ? `/admin/orders?${search}` : '/admin/orders';
  }

  return (
    <>
      <PageHead
        eyebrow="Commerce"
        title="Orders"
        blurb="Stripe holds the money. This list decides who gets access."
        actions={
          <Link
            href="/api/admin/orders/export"
            prefetch={false}
            className="border-border-default text-fg hover:border-accent hover:text-accent inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors"
          >
            Export CSV
          </Link>
        }
      />

      <StatRow>
        <PageStat
          label={`Gross sales · ${WINDOW_DAYS} days`}
          value={money(summary.grossCents, 'USD')}
          tone="dark"
        />
        <PageStat label="Paid" value={summary.paid} />
        <PageStat
          label="Failed payments"
          value={summary.failed}
          tone={summary.failed > 0 ? 'warning' : 'plain'}
        />
        <PageStat
          label="Refunded"
          value={money(summary.refundedCents, 'USD')}
        />
      </StatRow>

      {/*
        [min-w-0] A grid child is min-width:auto by default, so it grows
        to fit its widest content instead of letting an inner
        overflow-x-auto scroll. That one missing rule both stretched the
        dashboard past the viewport and clipped the last table column
        elsewhere. The class name carries the fix; this says why.
      */}
      <div className="grid items-start gap-5 xl:grid-cols-[1.9fr_1fr] [&>*]:min-w-0">
        <section className="border-border-default bg-bg-raised overflow-hidden rounded-2xl border shadow-sm">
          <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
            <FilterTabs
              label="Filter orders"
              active={view}
              tabs={(Object.keys(VIEWS) as OrderView[]).map((key) => ({
                key,
                label: VIEWS[key],
                count: counts[key],
                href: href({ view: key, page: 1 }),
              }))}
            />

            {/* A GET form, so the search lands in the URL and the result
                is a link somebody can send to a colleague. */}
            <search className="shrink-0">
              <form action="/admin/orders">
                {view === 'all' ? null : (
                  <input type="hidden" name="view" value={view} />
                )}
                <input
                  type="search"
                  name="q"
                  defaultValue={query}
                  placeholder="Order ID or email"
                  aria-label="Search orders by reference or email"
                  className="border-border-default bg-bg focus:border-accent w-full rounded-xl border px-3 py-2 text-sm outline-none lg:w-56"
                />
              </form>
            </search>
          </div>

          {listed.rows.length === 0 ? (
            <div className="p-4 pt-0">
              <EmptyState
                icon={<Receipt className="size-5" />}
                title={
                  query ? `Nothing matches “${query}”` : 'No orders here yet'
                }
                blurb={
                  query
                    ? 'Try the full order reference, or the buyer’s email address.'
                    : 'When somebody buys a workbook, the order appears here.'
                }
              />
            </div>
          ) : (
            <>
              {/* Scrollable rather than clipped: the section around
                  this has overflow-hidden, which cut the last column
                  off with no way to reach it. */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] table-fixed border-collapse text-sm">
                  {/*
                    Stated widths. Sized to its content the table lets
                    one long email widen the first column until Total is
                    pushed off the edge, so a desktop reader has to
                    scroll sideways through four columns.
                  */}
                  <colgroup>
                    <col />
                    <col className="w-[7.5rem]" />
                    <col className="w-[7rem]" />
                    <col className="w-[6rem]" />
                  </colgroup>
                  <caption className="sr-only">Orders, newest first</caption>
                  <thead>
                    <tr className="border-border-default border-b">
                      <th
                        scope="col"
                        className="text-fg-muted px-5 py-3 text-left font-medium"
                      >
                        Customer
                      </th>
                      <th
                        scope="col"
                        className="text-fg-muted px-3 py-3 text-left font-medium"
                      >
                        Order
                      </th>
                      <th
                        scope="col"
                        className="text-fg-muted px-3 py-3 text-left font-medium"
                      >
                        Status
                      </th>
                      <th
                        scope="col"
                        className="text-fg-muted px-5 py-3 text-right font-medium"
                      >
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {listed.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={`border-border-default border-b last:border-0 ${
                          row.number === openNumber ? 'bg-accent-subtle' : ''
                        }`}
                      >
                        <td className="px-5 py-3">
                          <Link
                            href={href({ order: row.number })}
                            className="flex items-center gap-3"
                          >
                            <Avatar
                              name={row.customerName}
                              email={row.email}
                              size="sm"
                            />
                            <span className="min-w-0">
                              <span className="text-fg block truncate font-semibold">
                                {displayNameOf(row.customerName, row.email)}
                              </span>
                              <span className="text-fg-muted block truncate text-xs">
                                {row.productTitle ?? `${row.itemCount} items`}
                              </span>
                            </span>
                          </Link>
                        </td>

                        <td className="px-3 py-3">
                          <span className="text-fg-muted block font-mono text-xs whitespace-nowrap">
                            ISK-{row.number}
                          </span>
                          <span className="text-fg-subtle block text-xs whitespace-nowrap">
                            {when(row.createdAt)}
                          </span>
                        </td>

                        <td className="px-3 py-3">
                          <span
                            className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                              TONE[row.status] ?? 'bg-bg-sunken text-fg-muted'
                            }`}
                          >
                            {WORDS[row.status] ?? row.status}
                          </span>
                        </td>

                        <td className="text-fg px-5 py-3 text-right font-semibold whitespace-nowrap">
                          {money(row.totalCents, row.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Pager
                noun="orders"
                shown={listed.rows.length}
                total={listed.total}
                previousHref={page > 1 ? href({ page: page - 1 }) : null}
                nextHref={
                  page * PER_PAGE < listed.total
                    ? href({ page: page + 1 })
                    : null
                }
              />
            </>
          )}
        </section>

        {open ? (
          <OrderPanel
            canRefund={canRefund(staff.role)}
            order={{
              id: open.id,
              number: open.number,
              customerName: open.customerName,
              email: open.email,
              status: open.status,
              totalCents: open.totalCents,
              subtotalCents: open.subtotalCents,
              currency: open.currency,
              createdAt: open.createdAt.toISOString(),
              lines: open.lines.map((line) => ({
                title: line.title,
                quantity: line.quantity,
                unitAmountCents: line.unitAmountCents,
              })),
              downloadsUsed: open.downloadsUsed,
              downloadLimit: open.downloadLimit,
              hasAccess: open.hasAccess,
            }}
          />
        ) : (
          <aside className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <h2 className="text-fg font-semibold">Open an order</h2>
            <p className="text-fg-muted mt-2 text-sm">
              Pick one on the left to see what was bought, whether access is
              live, and to refund it.
            </p>
          </aside>
        )}
      </div>
    </>
  );
}
