import 'server-only';

/**
 * webhooks.service.ts
 * Turning a Stripe event into paid orders and granted access.
 * Called by: the /api/webhooks/stripe route handler.
 *
 * This is the file where money becomes access, so the failure modes are
 * worth naming before the code:
 *
 *   grant without payment   someone gets a workbook free, forever
 *   payment without grant   a paying customer is locked out and emails us
 *   grant twice             harmless here, because the database refuses it
 *   charge the wrong amount caught before granting, never after
 *
 * The first is prevented by verifying the signature and re-checking the
 * amount against OUR order. The second is prevented by the self-healing
 * described below. The third is prevented by 3.1's partial unique index.
 *
 * Why this does not gate granting on "did I just mark it paid"
 * ------------------------------------------------------------
 * The obvious shape is: mark the order paid, and if that succeeded, grant
 * the entitlements. It reads correctly and it has a hole.
 *
 * `markPaidBySession` returns the order only when THAT call moved it from
 * pending, which is right for deciding "who won the race". But consider a
 * crash - a deploy, an OOM kill, a dropped connection - after the order is
 * marked paid and before the grants are written. Stripe retries. The
 * second attempt marks nothing, because the order is already paid, so on
 * the obvious shape it grants nothing either. The customer has paid and
 * has no access, and no further retry will ever fix it.
 *
 * So the transition and the granting are separate questions here:
 *
 *   is this order paid?        decide the transition, once, by
 *                              compare-and-set
 *   does it have its grants?   ensure them EVERY time, by upsert
 *
 * The second is safe to repeat because `entitlements_one_live_idx` makes
 * repetition a no-op, so a retry after any partial failure finishes the
 * job instead of skipping it. That is the whole idea: let the retry
 * CONVERGE on the right state rather than trusting our own record of how
 * far we got.
 */
import type { OrderRow } from '@/features/orders/server/orders.repository';
import type { StripeEvent } from './stripe-events.port';

/** The subset of the entitlements service this needs. */
export interface EntitlementsForWebhooks {
  grant(input: {
    userId: string;
    productId: string;
    access: 'download' | 'read_online';
    source: 'purchase' | 'membership' | 'manual';
    orderId?: string | null;
  }): Promise<{ id: string }>;
  revoke(
    userId: string,
    productId: string,
    access?: 'download' | 'read_online',
  ): Promise<number>;
}

/** The subset of the orders service this needs. */
export interface OrdersForWebhooks {
  getBySession(sessionId: string): Promise<OrderRow | null>;
  transition(
    orderId: string,
    to: 'paid' | 'failed' | 'refunded' | 'partially_refunded',
    fields?: { stripePaymentIntentId?: string },
  ): Promise<boolean>;
}

export interface EventsForWebhooks {
  claim(id: string, type: string): Promise<boolean>;
  /** True only once the work for this event has actually succeeded. */
  wasProcessed(id: string): Promise<boolean>;
  markProcessed(id: string): Promise<void>;
  markFailed(id: string, message: string): Promise<void>;
}

/**
 * What the route should do about an event.
 *
 * `retry` exists because the HTTP status we return is an instruction to
 * Stripe, not a description of our mood: anything other than 2xx asks for
 * the event again. So "we could not handle this, and a later attempt
 * might" and "we will never handle this" must be distinguishable here,
 * where the reason is known, rather than guessed at in the route.
 */
export type WebhookOutcome =
  | { status: 'handled'; detail: string }
  | { status: 'ignored'; detail: string }
  | { status: 'duplicate'; detail: string }
  | { status: 'retry'; detail: string };

export interface WebhookDeps {
  events: EventsForWebhooks;
  orders: OrdersForWebhooks;
  entitlements: EntitlementsForWebhooks;
}

/* Events we act on. Everything else is acknowledged and dropped. */
const HANDLED = new Set([
  'checkout.session.completed',
  'checkout.session.expired',
]);

export function createWebhooksService(deps: WebhookDeps) {
  const { events, orders, entitlements } = deps;

  /** Read a string field from an untrusted-shaped Stripe object. */
  function str(object: Record<string, unknown>, key: string): string | null {
    const value = object[key];
    return typeof value === 'string' && value !== '' ? value : null;
  }

  async function fulfil(
    session: Record<string, unknown>,
  ): Promise<WebhookOutcome> {
    const sessionId = str(session, 'id');
    if (!sessionId) {
      return { status: 'ignored', detail: 'session had no id' };
    }

    const order = await orders.getBySession(sessionId);

    if (!order) {
      /*
       * Not necessarily an error, and specifically not a permanent one.
       * Checkout writes the order, asks Stripe for a session, and only
       * then stores the session id - so a very fast webhook can arrive in
       * the gap, before the order knows its own session. Asking Stripe to
       * try again is exactly right; answering 200 here would throw away a
       * real payment.
       */
      return {
        status: 'retry',
        detail: `no order carries session ${sessionId} yet`,
      };
    }

    /*
     * The tamper check, and the reason it exists even though Stripe signed
     * the payload. A signature proves the event came from Stripe; it does
     * not prove the session was created with the amount we intended. These
     * are different claims, and only our own `orders` row knows the second
     * one. If they disagree, something is wrong that we do not understand,
     * and the correct response to not understanding a payment is to grant
     * nothing and say so loudly.
     */
    const amountTotal = session.amount_total;
    const currency = str(session, 'currency');

    if (typeof amountTotal !== 'number' || amountTotal !== order.totalCents) {
      return {
        status: 'ignored',
        detail:
          `order ${order.id} expected ${order.totalCents} but the session ` +
          `says ${String(amountTotal)} - refusing to grant anything`,
      };
    }

    if (currency !== null && currency.toUpperCase() !== order.currency) {
      return {
        status: 'ignored',
        detail:
          `order ${order.id} is in ${order.currency} but the session says ` +
          `${currency} - refusing to grant anything`,
      };
    }

    /*
     * Only a pending order is moved. An order already `paid` is a retry,
     * and `transition` answers false rather than throwing for exactly
     * that case; a `refunded` one must not quietly become paid again,
     * which `canTransition` refuses outright.
     */
    if (order.status === 'pending') {
      const paymentIntentId = str(session, 'payment_intent');
      await orders.transition(
        order.id,
        'paid',
        paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {},
      );
    }

    await ensureGrants(order);

    return { status: 'handled', detail: `order ${order.id} fulfilled` };
  }

  /**
   * Make sure every line of this order has its grant. Safe to repeat.
   *
   * `download` and not `read_online`: the ranking in access.ts has
   * download outrank reading, so one grant answers both questions and two
   * rows would be two things to revoke at refund time instead of one.
   */
  async function ensureGrants(order: OrderRow): Promise<void> {
    if (!order.userId) {
      /*
       * A guest sale. The schema allows it and checkout does not yet
       * create one, so this cannot happen today - but it is written down
       * rather than assumed, because the day guest checkout arrives this
       * line is the difference between a clear gap and a silent one.
       */
      return;
    }

    for (const item of order.items) {
      await entitlements.grant({
        userId: order.userId,
        productId: item.productId,
        access: 'download',
        source: 'purchase',
        orderId: order.id,
      });
    }
  }

  async function expire(
    session: Record<string, unknown>,
  ): Promise<WebhookOutcome> {
    const sessionId = str(session, 'id');
    if (!sessionId) {
      return { status: 'ignored', detail: 'session had no id' };
    }

    const order = await orders.getBySession(sessionId);
    if (!order) {
      return { status: 'ignored', detail: 'no order for an expired session' };
    }

    /*
     * Only pending orders expire. An order that reached `paid` between the
     * session expiring and this event arriving must keep its payment -
     * `canTransition` would refuse `paid -> failed` anyway, and this check
     * means we do not ask it to.
     */
    if (order.status !== 'pending') {
      return {
        status: 'ignored',
        detail: `order ${order.id} is ${order.status}, not pending`,
      };
    }

    await orders.transition(order.id, 'failed');
    return { status: 'handled', detail: `order ${order.id} marked failed` };
  }

  return {
    /**
     * Handle one already-verified event.
     *
     * Verification happens before this, in the route, because it needs the
     * raw request body. By the time an event reaches here it is genuinely
     * from Stripe; everything below is about what it MEANS.
     */
    async handle(event: StripeEvent): Promise<WebhookOutcome> {
      if (!HANDLED.has(event.type)) {
        /*
         * Acknowledged, not refused. Stripe sends whatever the endpoint is
         * subscribed to, and answering non-2xx to an event we simply do
         * not care about would have it retried for days and eventually
         * disable the endpoint - taking the events we DO care about with
         * it.
         */
        return { status: 'ignored', detail: `nothing to do for ${event.type}` };
      }

      const fresh = await events.claim(event.id, event.type);

      /*
       * A claim that fails means the id is already in the table. That is
       * usually a duplicate delivery of something finished - but it is
       * also what a crash mid-handling looks like, and those must not be
       * treated alike. The row says which: `processed_at` is only set
       * after the work succeeded.
       *
       * When it is null we carry on deliberately, because every step
       * below is idempotent and redoing them is how a half-finished
       * delivery gets finished. Skipping would preserve a tidy audit log
       * and leave a paying customer without their workbook.
       */
      if (!fresh && (await events.wasProcessed(event.id))) {
        return { status: 'duplicate', detail: `${event.id} already done` };
      }

      try {
        const object = event.data.object;
        const outcome =
          event.type === 'checkout.session.completed'
            ? await fulfil(object)
            : await expire(object);

        if (outcome.status === 'retry') {
          await events.markFailed(event.id, outcome.detail);
          return outcome;
        }

        await events.markProcessed(event.id);
        return outcome;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'unknown failure';
        await events.markFailed(event.id, message);
        throw error;
      }
    },
  };
}
