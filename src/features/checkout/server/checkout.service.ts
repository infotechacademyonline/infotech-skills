import 'server-only';

/**
 * checkout.service.ts
 * Turning a basket into a pending order and a payment page.
 * Called by: checkout.actions.ts.
 *
 *   1. refuse if payments are not configured
 *   2. write a pending order, priced from OUR tables
 *   3. ask the provider for a payment page, priced from THAT ORDER
 *   4. store the session id on the order
 *   5. hand the URL back
 *
 * Why the order is written BEFORE the payment page (steps 2 then 3)
 * -----------------------------------------------------------------
 * Two writes to two different systems, and no transaction spans both. So
 * one of them is going to be first, and a process can die between them.
 * That makes this a choice between two failure modes rather than a choice
 * between failing and not failing:
 *
 *   Session first, then order. We die in between: Stripe now has a live
 *   payment page for a sale we have no record of. A customer can pay it.
 *   The webhook arrives, looks for the order, finds nothing - and we are
 *   holding money with no idea what it bought. Recovering means reading
 *   the Stripe dashboard by hand.
 *
 *   Order first, then session. We die in between: we have a `pending`
 *   order that nobody can pay, because no payment page exists. The
 *   customer sees an error and clicks Buy again. The stray row is swept by
 *   `listStalePending`, which 3.1 built for exactly this.
 *
 * Neither is "no failure". The first loses money and needs a human; the
 * second leaves a tidy, already-handled bit of litter. When you cannot
 * make a sequence atomic, order it so the likely failure is the one you
 * can clean up - and make sure something actually cleans it up.
 *
 * One pricing read, not two
 * -------------------------
 * An earlier draft of this file called `orders.quote()` first, to get
 * product titles for the payment page, and then `createPending()`, which
 * prices the basket again internally. Two reads milliseconds apart, so it
 * also carried a guard: compare the two totals and refuse if they had
 * moved.
 *
 * That guard was treating a self-inflicted wound. `createPending` returns
 * the order WITH its items, and `orders.repository.itemsFor` inner-joins
 * `products` - so every line already carries `productTitle` alongside
 * `unitAmountCents`. The titles were available from the order all along,
 * the second read bought nothing, and the window it opened was the only
 * reason a window existed.
 *
 * So both are gone. The lesson is worth more than the code: when you find
 * yourself writing a check for two reads disagreeing, first ask why you
 * are reading twice. Removing the second read beats detecting the
 * disagreement, because there is then no window left to be unlucky in.
 */
import type { OrderRow } from '@/features/orders/server/orders.repository';
import type { PaymentGateway } from './payments.port';

/**
 * The slice of the orders service that checkout uses.
 *
 * Spelled out as its own interface rather than taking the whole service,
 * for the same reason payments.port.ts is narrow: it says exactly what
 * this file depends on, and it lets the test supply two small functions
 * instead of impersonating an entire service.
 */
export interface OrdersForCheckout {
  createPending(input: {
    userId: string | null;
    email: string;
    productIds: readonly string[];
  }): Promise<OrderRow>;
  attachCheckoutSession(orderId: string, sessionId: string): Promise<boolean>;
}

/** A refusal a caller is expected to handle, with a code worth logging. */
export class CheckoutError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CheckoutError';
    this.code = code;
  }
}

export interface StartedCheckout {
  orderId: string;
  /** Where to send the browser. The caller redirects; see the actions file. */
  url: string;
}

export interface CheckoutDeps {
  gateway: PaymentGateway;
  orders: OrdersForCheckout;
  /** Absolute site origin, e.g. https://skills.infotech.africa. No slash. */
  baseUrl: string;
  /** Whether a payment provider is actually wired up. */
  isConfigured: () => boolean;
}

export function createCheckoutService(deps: CheckoutDeps) {
  const { gateway, orders, baseUrl, isConfigured } = deps;

  return {
    /**
     * Begin a purchase. Returns the URL to send the customer to.
     *
     * Note what this does NOT take: any amount, any currency, any product
     * name. Only who is buying and which products. Everything with a money
     * value attached is read from our own tables, because a Server Action
     * is a public POST endpoint and a parameter is a thing an attacker can
     * set. There is no `price` argument to tamper with.
     */
    async start(input: {
      userId: string;
      email: string;
      productIds: readonly string[];
    }): Promise<StartedCheckout> {
      /*
       * Asked here as well as by the Buy button. The button decides whether
       * to offer checkout; this decides whether to perform it. Only the
       * second one is load-bearing, because curl does not read the page.
       */
      if (!isConfigured()) {
        throw new CheckoutError(
          'ISK-CHK-503',
          'Payments are not configured on this server.',
        );
      }

      if (input.productIds.length === 0) {
        throw new CheckoutError('ISK-CHK-400', 'There is nothing to buy.');
      }

      /*
       * Prices, titles and the order id all come out of this one call.
       * `createPending` prices the basket from `products` and `prices` and
       * throws ISK-ORD-404 if any line is not sellable - which is how a
       * free product with no price row, or a draft, is refused.
       */
      const order = await orders.createPending({
        userId: input.userId,
        email: input.email,
        productIds: input.productIds,
      });

      const session = await gateway.createCheckoutSession({
        orderId: order.id,
        currency: order.currency,
        email: order.email,
        /*
         * Built from the ORDER's items, which is the ledger. The row we
         * will later mark `paid` must be the one that matches what the
         * customer was charged, so the amounts shown on the payment page
         * and the amounts recorded against the sale come from the same
         * read of the same rows.
         */
        lines: order.items.map((item) => ({
          name: item.productTitle,
          unitAmountCents: item.unitAmountCents,
          quantity: item.quantity,
        })),
        /*
         * `{CHECKOUT_SESSION_ID}` is a literal placeholder Stripe expands
         * when it builds the redirect, so the success page can ask about
         * the session the customer actually paid on. It is NOT trusted as
         * proof of payment - anybody can type a URL. The success page uses
         * it to look up an order and show its status; the webhook is what
         * grants anything.
         */
        successUrl: `${baseUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${baseUrl}/checkout/cancelled?order_id=${order.id}`,
      });

      /*
       * Written last, and allowed to answer false.
       *
       * `attachCheckoutSession` only writes when the column is still null
       * (3.1 put `isNull(...)` in the WHERE clause), so a false here means
       * some other call already attached a session to this order. Thanks to
       * the gateway's idempotency key that session is THIS session, so
       * there is nothing to fix and nothing to tell the customer.
       *
       * A thrown error is a different matter and is left to propagate: the
       * order would keep no session id, the webhook could not find it by
       * session, and we would rather fail before the customer pays than
       * take money we cannot match up.
       */
      await orders.attachCheckoutSession(order.id, session.id);

      return { orderId: order.id, url: session.url };
    },
  };
}
