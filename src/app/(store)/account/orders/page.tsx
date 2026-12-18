import { Check, Download, ExternalLink, Receipt } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { requireUser } from '@/features/auth/server/session';
import { BuyerBookCover } from '@/features/buyer/components/buyer-book-card';
import { BuyerPageHeader } from '@/features/buyer/components/buyer-page-header';
import { orders } from '@/features/orders/server';
import { statusCopy } from '@/features/orders/status-copy';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = {
  title: 'Orders & receipts',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

export default async function OrdersPage() {
  const user = await requireUser('/profile/orders');
  const history = await orders().listForUserWithItems(user.id, 50);
  const selected = history[0] ?? null;

  return (
    <main className="bg-bg-sunken min-h-full">
      <BuyerPageHeader
        title="Orders & receipts"
        subtitle="Every purchase and membership payment, with a receipt ready to download."
        active="orders"
      />
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {history.length === 0 ? (
          <div className="border-border-default bg-bg-raised rounded-3xl border p-10 text-center shadow-sm">
            <Receipt className="text-accent mx-auto size-8" aria-hidden />
            <h2 className="font-display mt-4 text-2xl font-bold">
              No orders yet
            </h2>
            <p className="text-fg-muted mx-auto mt-2 max-w-md text-sm">
              Start with the free CertReady playbook, or browse the catalogue
              for your next resource.
            </p>
            <Link
              href="/shop"
              className="bg-accent text-fg-on-accent shadow-accent mt-5 inline-flex rounded-xl px-5 py-3 text-sm font-semibold"
            >
              Browse the shop
            </Link>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1.45fr_0.75fr]">
            <div className="flex flex-col gap-4">
              <section className="border-border-default bg-bg-raised overflow-hidden rounded-3xl border shadow-sm">
                <div className="border-border-default flex items-center justify-between gap-4 border-b px-5 py-4">
                  <h2 className="font-display text-lg font-bold">
                    Order history
                  </h2>
                  <span className="text-fg-muted text-sm">
                    {history.length} {history.length === 1 ? 'order' : 'orders'}
                  </span>
                </div>
                <div className="divide-border-default divide-y">
                  {history.map((order) => {
                    const status = statusCopy(order.status);
                    const firstItem = order.items[0];
                    return (
                      <div
                        key={order.id}
                        className="flex flex-wrap items-center gap-4 px-5 py-4"
                      >
                        <div className="bg-accent-subtle grid size-10 shrink-0 place-items-center rounded-xl">
                          {firstItem ? (
                            <BuyerBookCover
                              slug={firstItem.productSlug}
                              title={firstItem.productTitle}
                              className="size-10 rounded-xl"
                            />
                          ) : (
                            <Receipt
                              className="text-accent size-4"
                              aria-hidden
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-fg truncate text-sm font-semibold">
                            {firstItem?.productTitle ?? 'Order receipt'}
                          </p>
                          <p className="text-fg-muted mt-0.5 text-xs">
                            ISK-{order.id.slice(0, 6).toUpperCase()} ·{' '}
                            {dateFormatter.format(order.createdAt)}
                          </p>
                        </div>
                        <Badge tone={status.tone}>
                          <span aria-hidden>●</span>
                          {status.label}
                        </Badge>
                        <p className="text-fg w-20 text-right text-sm font-semibold">
                          {formatCents(order.totalCents, order.currency)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="bg-navy-900 text-on-navy rounded-3xl p-6 shadow-lg sm:flex sm:items-center sm:justify-between sm:gap-5">
                <div>
                  <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
                    Membership billing
                  </p>
                  <p className="font-display mt-1 text-2xl font-bold">
                    Membership payments
                  </p>
                  <p className="text-on-navy-muted mt-1 text-sm">
                    Cards and invoices are handled securely by Stripe.
                  </p>
                </div>
                <Link
                  href="/profile/membership"
                  className="text-navy-900 mt-4 inline-flex items-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold sm:mt-0"
                >
                  Manage billing{' '}
                  <ExternalLink className="ml-2 size-4" aria-hidden />
                </Link>
              </section>
            </div>

            {selected && (
              <aside className="border-border-default bg-bg-raised relative overflow-hidden rounded-3xl border p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <p className="text-fg-muted text-xs font-bold tracking-[0.16em] uppercase">
                    Receipt
                  </p>
                  <span className="bg-success/10 text-success grid size-8 place-items-center rounded-full">
                    <Check className="size-4" aria-hidden />
                  </span>
                </div>
                <p className="text-fg mt-2 font-mono text-sm">
                  ISK-{selected.id.slice(0, 6).toUpperCase()}
                </p>
                <dl className="mt-6 space-y-3 text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-fg-muted">Date</dt>
                    <dd className="text-fg font-medium">
                      {dateFormatter.format(selected.createdAt)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-fg-muted">Item</dt>
                    <dd className="text-fg max-w-[12rem] text-right font-medium">
                      {selected.items[0]?.productTitle ?? 'Digital product'}
                    </dd>
                  </div>
                </dl>
                <div className="border-border-default mt-5 border-t pt-5">
                  <div className="flex items-end justify-between gap-3">
                    <span className="text-fg font-semibold">Total paid</span>
                    <span className="font-display text-3xl font-extrabold">
                      {formatCents(selected.totalCents, selected.currency)}
                    </span>
                  </div>
                </div>
                <div className="bg-bg-sunken text-fg-muted mt-5 rounded-2xl p-3 text-xs">
                  Your copy is licensed to you. Every page carries your name and
                  order number.
                </div>
                <Link
                  href="/profile/library"
                  className="bg-navy-900 text-on-navy mt-5 inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold"
                >
                  Open in Library
                </Link>
                {selected.items[0] && (
                  <a
                    href={`/api/download/${selected.items[0].productSlug}`}
                    className="border-border-default text-fg mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold"
                  >
                    <Download className="size-4" aria-hidden /> Download PDF
                  </a>
                )}
                <p className="text-fg-subtle mt-4 text-center text-xs">
                  Need help?{' '}
                  <Link href="/refunds" className="text-accent underline">
                    Review refunds
                  </Link>
                </p>
              </aside>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
