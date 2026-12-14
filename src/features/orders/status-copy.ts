/**
 * Order status in words a customer would use, with a tone to match.
 *
 * Shared by the orders page and the dashboard's preview of it. It lives
 * here rather than in either page because the two must never disagree:
 * a dashboard that calls an order "Refunded" while the receipt beneath it
 * says "Partly refunded" is worse than either label alone.
 *
 * Not in ./status.ts, which is the state MACHINE - what may follow what,
 * and which states count as paid. That file is decided by the business;
 * this one is decided by whoever writes the copy, and they change for
 * different reasons.
 */

import type { BadgeTone } from '@/components/ui/badge';

export interface StatusCopy {
  label: string;
  tone: BadgeTone;
}

export const ORDER_STATUS_COPY: Record<string, StatusCopy> = {
  paid: { label: 'Paid', tone: 'success' },
  /* The one state where something may still be expected of them. */
  pending: { label: 'Not finished', tone: 'warning' },
  failed: { label: 'Payment failed', tone: 'warning' },
  refunded: { label: 'Refunded', tone: 'neutral' },
  partially_refunded: { label: 'Partly refunded', tone: 'neutral' },
};

/** The copy for a status, falling back to the raw value rather than hiding it. */
export function statusCopy(status: string): StatusCopy {
  return ORDER_STATUS_COPY[status] ?? { label: status, tone: 'neutral' };
}
