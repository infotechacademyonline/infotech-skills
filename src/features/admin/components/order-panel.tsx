'use client';

/**
 * order-panel.tsx
 * One order, opened beside the list: what was bought, what was charged,
 * how much of the download allowance is gone, and the refund.
 *
 * A client component for the refund alone. Giving money back is the one
 * irreversible thing on this screen, so it asks for a reason and makes
 * the person confirm - and both of those are browser state.
 */

import { cn } from 'cn';
import { useActionState, useId, useState } from 'react';
import { Avatar, displayNameOf } from '@/components/ui/avatar';
import { refundOrderAction } from '../actions';

export interface PanelOrder {
  id: string;
  number: number;
  customerName: string | null;
  email: string;
  status: string;
  totalCents: number;
  subtotalCents: number;
  currency: string;
  createdAt: string;
  lines: { title: string; quantity: number; unitAmountCents: number }[];
  downloadsUsed: number;
  downloadLimit: number | null;
  hasAccess: boolean;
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
    currency: currency.toUpperCase() || 'USD',
  }).format(cents / 100);
}

export function OrderPanel({
  order,
  canRefund,
}: {
  order: PanelOrder;
  /*
   * Worked out on the server from the signed-in role. This hides the
   * button; it does NOT protect the money - requireAdmin inside the
   * action does that, and it runs whether or not this component ever
   * rendered. What hiding buys is that support staff are told why they
   * cannot do it, instead of finding out from an error after typing a
   * reason.
   */
  canRefund: boolean;
}) {
  const [state, refund, refunding] = useActionState(refundOrderAction, {});
  const [confirming, setConfirming] = useState(false);
  const reasonId = useId();

  const refundable = order.status === 'paid' && order.totalCents > 0;
  const slots = Array.from(
    { length: order.downloadLimit ?? 0 },
    (_, index) => index + 1,
  );
  const name = displayNameOf(order.customerName, order.email);

  return (
    <aside className="border-border-default bg-bg-raised overflow-hidden rounded-2xl border shadow-sm">
      <div className="bg-navy-900 p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-on-navy-muted font-mono text-xs">
            ISK-{order.number}
          </p>
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-xs font-semibold',
              TONE[order.status] ?? 'bg-on-navy/10 text-on-navy-muted',
            )}
          >
            {WORDS[order.status] ?? order.status}
          </span>
        </div>

        <p className="text-on-navy mt-2 text-3xl font-bold tracking-tight">
          {money(order.totalCents, order.currency)}
        </p>

        <div className="mt-3 flex items-center gap-2">
          <Avatar name={order.customerName} email={order.email} size="sm" />
          <p className="text-on-navy-muted min-w-0 truncate text-sm">
            {name}
            {name === order.email ? '' : ` · ${order.email}`}
          </p>
        </div>
      </div>

      <div className="p-5">
        {order.lines.map((line) => (
          <div
            key={`${line.title}-${line.unitAmountCents}`}
            className="flex items-baseline justify-between gap-4 py-1"
          >
            <span className="text-fg min-w-0 text-sm font-medium">
              {line.title}
              {line.quantity > 1 ? ` × ${line.quantity}` : ''}
            </span>
            <span className="text-fg shrink-0 text-sm font-semibold">
              {money(line.unitAmountCents * line.quantity, order.currency)}
            </span>
          </div>
        ))}

        <div className="text-fg-muted mt-2 flex items-baseline justify-between gap-4 py-1 text-sm">
          <span>Discount</span>
          <span>
            {money(
              Math.max(0, order.subtotalCents - order.totalCents),
              order.currency,
            )}
          </span>
        </div>
        <div className="text-fg-muted flex items-baseline justify-between gap-4 py-1 text-sm">
          <span>Sales tax</span>
          {/* Stripe Tax computes and remits it; the shop never sees a
              figure it could print here, and inventing 0.00 would read
              as "no tax was charged". */}
          <span>Handled by Stripe</span>
        </div>

        <div className="border-border-default mt-4 border-t border-dashed pt-4">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-fg text-sm font-semibold">Downloads</p>
            <p className="text-fg-muted text-xs">
              {order.downloadLimit === null
                ? `${order.downloadsUsed} so far · no limit`
                : `${order.downloadsUsed} of ${order.downloadLimit} used`}
            </p>
          </div>

          {order.downloadLimit === null ? null : (
            <div
              className="bg-bg-sunken mt-2 flex h-2 gap-1 overflow-hidden rounded-full"
              role="img"
              aria-label={`${order.downloadsUsed} of ${order.downloadLimit} downloads used`}
            >
              {/* Keyed by the slot's own number. These pips have no
                  identity beyond their position, but the index is
                  still the wrong key to write: it is the habit that
                  breaks the next list, where the rows do move. */}
              {slots.map((slot) => (
                <span
                  key={slot}
                  className={cn(
                    'flex-1 rounded-full',
                    slot <= order.downloadsUsed
                      ? 'bg-success'
                      : 'bg-border-default',
                  )}
                />
              ))}
            </div>
          )}

          <p className="text-fg-subtle mt-2 text-xs">
            Counted for this customer across every order of the same workbook —
            the download log records no order.
          </p>
        </div>

        <p
          className={cn(
            'mt-4 rounded-xl px-3 py-2 text-xs font-medium',
            order.hasAccess
              ? 'bg-success/10 text-success'
              : 'bg-bg-sunken text-fg-muted',
          )}
        >
          {order.hasAccess
            ? 'Access is live — the buyer can download.'
            : 'No live access from this order.'}
        </p>

        {state.error ? (
          <p
            role="alert"
            className="bg-danger/10 text-danger mt-4 rounded-xl px-3 py-2 text-sm font-medium"
          >
            {state.error}
          </p>
        ) : null}
        {state.done ? (
          <p
            role="status"
            className="bg-success/10 text-success mt-4 rounded-xl px-3 py-2 text-sm font-medium"
          >
            {state.done}
          </p>
        ) : null}

        {refundable && !canRefund ? (
          <p className="bg-bg-sunken text-fg-muted mt-4 rounded-xl px-3 py-2 text-sm">
            Refunding needs the admin role. Ask an admin, or an owner.
          </p>
        ) : null}

        {refundable && canRefund ? (
          confirming ? (
            <form action={refund} className="mt-4">
              <input type="hidden" name="orderId" value={order.id} />
              <label
                htmlFor={reasonId}
                className="text-fg block text-sm font-medium"
              >
                Why is this being refunded?
              </label>
              <textarea
                id={reasonId}
                name="reason"
                required
                rows={2}
                placeholder="Goes in the audit log, permanently."
                className="border-border-default bg-bg focus:border-accent mt-1.5 w-full rounded-xl border px-3 py-2 text-sm outline-none"
              />
              <div className="mt-3 flex gap-2">
                <button
                  type="submit"
                  disabled={refunding}
                  className="bg-danger flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {refunding
                    ? 'Refunding…'
                    : `Refund ${money(order.totalCents, order.currency)}`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="border-border-default text-fg rounded-xl border px-4 py-2.5 text-sm font-medium"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="border-danger/30 bg-danger/5 text-danger hover:bg-danger/10 mt-4 w-full rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors"
            >
              Refund {money(order.totalCents, order.currency)}
            </button>
          )
        ) : null}

        <p className="text-fg-subtle mt-3 text-xs">
          A refund removes access and is written to the audit log.
        </p>
      </div>
    </aside>
  );
}
