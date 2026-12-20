/**
 * payments.port.ts
 * What checkout needs from a payment provider, and nothing more.
 * Called by: checkout.service.ts (depends on it), stripe.gateway.ts
 * (implements it), and the fake in checkout.service.test.ts.
 *
 * What a "port" is, and why bother
 * --------------------------------
 * The checkout service has interesting rules: price from our own tables,
 * create the order before the session, refuse a basket we cannot sell.
 * Those rules are what we most want to test, and they have nothing to do
 * with Stripe.
 *
 * If the service called `stripe.checkout.sessions.create(...)` directly,
 * testing any of it would mean one of three bad options: talk to Stripe
 * over the network (slow, needs keys, charges nobody but still rate
 * limits), mock the whole SDK (a fake shaped like somebody else's library,
 * which breaks when they reshape it), or not test it (no).
 *
 * So the service depends on this instead - three types and one method. The
 * real implementation wraps Stripe; the test implementation is about ten
 * lines and records what it was asked. Neither the service nor its tests
 * mention Stripe at all.
 *
 * This is the same shape the orders service already has, where the service
 * takes repositories as arguments rather than importing the database. The
 * general name for it is dependency inversion: the interesting code states
 * what it needs, and the boring code at the edge conforms. The practical
 * payoff is the one above - the tests get to be fast and honest at once.
 *
 * Note what is NOT here: no payment methods, no tax behaviour, no Stripe
 * ids, no card fields. A port is meant to be the narrowest thing that does
 * the job, because every extra member is another thing the fake has to
 * imitate and another way the two implementations can drift apart.
 */

/** One line on the hosted payment page. */
export interface CheckoutLine {
  /** Shown to the customer. Cosmetic: it is not what we charge against. */
  name: string;
  /** Whole cents, from our own `prices` table. Never from the browser. */
  unitAmountCents: number;
  quantity: number;
}

/** Everything the provider needs to put up a payment page. */
export interface CheckoutSessionRequest {
  /*
   * Our order id, which does two jobs: it travels with the session so the
   * webhook can find its way back to our ledger, and it is the idempotency
   * key - one order gets one session, however many times the customer
   * double-clicks Buy.
   */
  orderId: string;
  /** ISO 4217, upper case. Our schema allows one; see orders_currency_is_iso. */
  currency: string;
  /** Pre-filled on the payment page so the receipt reaches the right person. */
  email: string;
  lines: readonly CheckoutLine[];
  /** Absolute URLs. The provider redirects the browser to one of these. */
  successUrl: string;
  cancelUrl: string;
}

/** What we get back, reduced to the two things we actually use. */
export interface CheckoutSession {
  /** The provider's session id, which we store on the order. */
  id: string;
  /** Where to send the browser to pay. */
  url: string;
}

/**
 * Starting a membership.
 *
 * A separate request type from CheckoutSessionRequest rather than a
 * flag on it, because the two have almost nothing in common: a sale
 * has lines, quantities and a total, and a subscription has one plan
 * and a rhythm. Folding them together would mean a `lines` array that
 * must hold exactly one item and a `quantity` that must be 1, both
 * enforced by comment rather than by type.
 */
export interface SubscriptionSessionRequest {
  /** Ours. Travels in metadata so the webhook can find the plan again. */
  planId: string;
  /** Ours. The person subscribing, likewise. */
  userId: string;
  /** What the plan is called on the Stripe page. */
  planName: string;
  amountCents: number;
  currency: string;
  interval: 'month' | 'year';
  email: string;
  successUrl: string;
  cancelUrl: string;
}

/**
 * A payment provider, as far as checkout is concerned.
 */
/**
 * Asking for money back.
 *
 * The amount is optional: omitting it refunds the remaining balance, while
 * a smaller whole-cent amount supports a partial refund. The gateway folds
 * the amount into its idempotency key so repeated requests remain safe.
 */
export interface RefundRequest {
  /** Ours, used as the idempotency key. */
  orderId: string;
  /** Stripe's id for the payment being reversed. */
  paymentIntentId: string;
  /** Optional whole-cent amount. Omit for a full refund. */
  amountCents?: number;
}

export interface RefundResult {
  id: string;
  amountCents: number;
  /** Stripe's own word: succeeded, pending, failed, canceled. */
  status: string;
}

export interface PaymentGateway {
  createCheckoutSession(
    request: CheckoutSessionRequest,
  ): Promise<CheckoutSession>;

  /**
   * Starts a membership. Returns the same two fields as a sale,
   * because the browser does the same thing with them.
   */
  createSubscriptionSession(
    request: SubscriptionSessionRequest,
  ): Promise<CheckoutSession>;

  refund(request: RefundRequest): Promise<RefundResult>;
}
