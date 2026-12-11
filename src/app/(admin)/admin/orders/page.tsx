/**
 * (admin)/admin/orders/page.tsx
 * Recent orders, and the one place money can be sent back.
 *
 * The list is readable by any staff member; the refund form is only
 * rendered for `admin`, and the action behind it checks again. Hiding a
 * button is a courtesy to the person using the panel, never a control.
 */
import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';
import { RefundForm } from '@/features/admin/refund-form';
import { canRefund } from '@/features/admin/roles';
import { adminOrders } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import { format, money } from '@/lib/money';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

function amount(cents: number, currency: string): string {
  if (currency.toUpperCase() !== 'USD') {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }

  return format(money(cents));
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const staff = await requireStaff();
  const { email } = await searchParams;
  const wanted = email?.trim() ?? '';

  const { orders, more } = await adminOrders().list({
    limit: 50,
    ...(wanted === '' ? {} : { email: wanted }),
  });

  const mayRefund = canRefund(staff.role);

  return (
    <>
      <h1 className="text-fg mb-2 text-2xl font-bold tracking-tight">Orders</h1>
      <p className="text-fg-muted mb-6 text-sm">
        Newest first. Refunding is limited to admins, and reverses the whole
        payment — partial refunds are not built.
      </p>

      <form method="get" className="mb-8 flex flex-wrap items-end gap-2">
        <label className="flex-1 text-sm">
          <span className="text-fg mb-1 block font-medium">
            Filter by email (optional)
          </span>
          <input
            type="email"
            name="email"
            defaultValue={wanted}
            placeholder="customer@example.com"
            className="border-border bg-surface text-fg w-full rounded-md border px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          className="bg-accent text-accent-fg rounded-md px-4 py-2 text-sm font-medium"
        >
          Filter
        </button>
      </form>

      {orders.length === 0 ? (
        <Card className="p-6">
          <p className="text-fg text-sm font-semibold">No orders</p>
          <p className="text-fg-muted mt-1 text-xs">
            {wanted === ''
              ? 'Nothing has been bought yet.'
              : `Nothing bought by ${wanted}.`}
          </p>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-2 p-0">
          {orders.map((order) => (
            <li key={order.id}>
              <Card className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-fg text-sm font-semibold">
                    {amount(order.totalCents, order.currency)} · {order.email}
                  </p>
                  <time
                    dateTime={order.createdAt.toISOString()}
                    className="text-fg-subtle text-xs"
                  >
                    {when.format(order.createdAt)} UTC
                  </time>
                </div>

                <p className="text-fg-muted mt-1 text-xs">
                  <span className="font-mono">{order.status}</span> ·{' '}
                  <span className="font-mono">{order.id}</span>
                </p>

                {/*
                  Only a paid order can be refunded, and only an admin
                  sees the form. Everyone else is told why there is no
                  button, rather than being left wondering.
                */}
                {order.status === 'paid' && mayRefund && (
                  <RefundForm
                    orderId={order.id}
                    label={amount(order.totalCents, order.currency)}
                    email={order.email}
                  />
                )}

                {order.status === 'paid' && !mayRefund && (
                  <p className="text-fg-subtle mt-2 text-xs">
                    Refunding needs the admin role.
                  </p>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {more && (
        <p className="text-fg-subtle mt-4 text-xs">
          Showing the 50 most recent. Paging further back is not built yet.
        </p>
      )}
    </>
  );
}
