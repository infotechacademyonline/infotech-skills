/**
 * status.ts
 * The order lifecycle: which status may follow which, and which are final.
 * Called by: the orders service, the Stripe webhook, and the account pages.
 *
 * Pure functions over a constant table. No database, no Stripe, no clock -
 * so it is importable in a browser bundle and testable without either.
 * `access.ts` in the entitlements feature is the same shape for the same
 * reason: the rules that are easiest to get wrong are the ones worth
 * isolating from everything that makes a test slow.
 *
 * Why a transition table at all, rather than just assigning the new status?
 *
 * Because Stripe's events are not ordered and not unique. They are retried,
 * they can arrive late, and two of them can be in flight at once. Three real
 * failures this table refuses, each of which silently corrupts an order if
 * the webhook simply writes what the event implies:
 *
 *   1. A `checkout.session.completed` redelivered after a refund would move
 *      the order from `refunded` back to `paid` - restoring access to
 *      somebody who has their money back.
 *   2. A late `async_payment_failed` for a bank debit that did eventually
 *      clear would move `paid` to `failed`, revoking a genuine purchase.
 *   3. A duplicate refund notification would overwrite
 *      `partially_refunded` with `refunded`, or the reverse, depending
 *      purely on which arrived last.
 *
 * None of those is an exotic case. All three are what at-least-once delivery
 * means in practice.
 */

/**
 * Every status an order can hold, matching the `order_status` enum in
 * Postgres. Exported as a constant array rather than only a type so runtime
 * code can validate a string that came from outside - a URL, a form, a
 * webhook payload - instead of casting and hoping.
 */
export const ORDER_STATUS = [
  'pending',
  'paid',
  'failed',
  'refunded',
  'partially_refunded',
] as const;

export type OrderStatus = (typeof ORDER_STATUS)[number];

/** True for a string that really is one of ours. Use before any cast. */
export function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    typeof value === 'string' &&
    (ORDER_STATUS as readonly string[]).includes(value)
  );
}

/**
 * What may follow what.
 *
 *   pending             -> paid, failed
 *   paid                -> refunded, partially_refunded
 *   partially_refunded  -> refunded          (the rest is returned later)
 *   failed              -> nothing
 *   refunded            -> nothing
 *
 * Two entries deserve their reasons written down:
 *
 * `partially_refunded -> refunded` is allowed because refunds genuinely
 * arrive in instalments - one line of a three-workbook order today, the rest
 * next week. The reverse is NOT allowed: once everything is back, there is
 * nothing left to partially refund, so such an event is a duplicate.
 *
 * `failed` is terminal rather than returning to `pending`. A customer whose
 * card was declined starts a NEW checkout session, which is a new order row.
 * Reusing the failed one would mean two payment attempts sharing a single
 * `stripe_checkout_session_id` column, and the unique index would refuse the
 * second one anyway.
 */
const ALLOWED: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  pending: ['paid', 'failed'],
  paid: ['refunded', 'partially_refunded'],
  partially_refunded: ['refunded'],
  failed: [],
  refunded: [],
};

/**
 * May an order move from `from` to `to`?
 *
 * Moving to the status it already holds returns false. That is not an error
 * the caller should panic about - it is the ordinary signal "this event has
 * already been applied, do nothing" - but it is emphatically not a
 * transition, and treating it as one would make a redelivered webhook write
 * a second time.
 *
 * `Object.hasOwn` rather than a plain lookup, and this is a real trap rather
 * than defensive clutter: `ALLOWED['toString']` is an inherited FUNCTION, not
 * undefined, so `ALLOWED[from] ?? []` would sail straight past the fallback
 * and then throw on `.includes`. An order status arriving from a webhook
 * payload is attacker-adjacent data. The same guard protects
 * `shapeForToken` and the entitlements access ranking, for the same reason.
 */
export function canTransition(from: unknown, to: unknown): boolean {
  if (!isOrderStatus(from) || !isOrderStatus(to)) return false;
  if (!Object.hasOwn(ALLOWED, from)) return false;
  return ALLOWED[from].includes(to);
}

/** Nothing can follow this status. Nothing further will ever change. */
export function isTerminalStatus(status: unknown): boolean {
  if (!isOrderStatus(status)) return false;
  if (!Object.hasOwn(ALLOWED, status)) return false;
  return ALLOWED[status].length === 0;
}

/** True once the customer's money has actually arrived. */
export function isPaidStatus(status: unknown): boolean {
  return status === 'paid' || status === 'partially_refunded';
}
