/**
 * orders.service.ts
 * The rules of the order ledger. The only part of this feature the app sees.
 * Called by: checkout session creation, the Stripe webhook, account pages.
 *
 * The repository knows SQL. This knows what is allowed. The division matters
 * most at the two points below:
 *
 *   quoting   the browser names products; WE name the prices (see quote())
 *   moving    `canTransition` decides if a move is legal, the repository's
 *             compare-and-set decides who wins the race
 */
import 'server-only';
import {
  type Currency,
  type Money,
  money,
  subtract,
  sum,
  zero,
} from '@/lib/money';
import { canTransition, type OrderStatus } from '../status';
import type {
  createOrdersRepository,
  NewOrderItem,
  OrderRow,
} from './orders.repository';
import type {
  createPricingRepository,
  PurchasableLine,
} from './pricing.repository';

type OrdersRepository = ReturnType<typeof createOrdersRepository>;
type PricingRepository = ReturnType<typeof createPricingRepository>;

/**
 * A refusal the caller is expected to handle, as opposed to a bug.
 *
 * One class with a code, per blueprint section 14. A code rather than a
 * message match, because messages get reworded for humans and a `catch` that
 * greps English breaks when somebody fixes a typo.
 */
export class OrderError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'OrderError';
    this.code = code;
  }
}

/** What the customer is trying to buy: ids only, never amounts. */
export interface QuoteRequest {
  productIds: readonly string[];
  /*
   * `| undefined` spelled out because tsconfig sets
   * exactOptionalPropertyTypes, which distinguishes "property absent" from
   * "property present and undefined". Passing through an optional value from
   * a caller produces the second, so the type has to admit it.
   */
  currency?: string | undefined;
}

/** Our own figures for that, ready to become an order. */
export interface Quote {
  lines: PurchasableLine[];
  currency: string;
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
}

export function createOrdersService(
  repository: OrdersRepository,
  pricing: PricingRepository,
) {
  /**
   * Price a basket from our own tables.
   *
   * Takes product ids and returns money. Nothing the browser sent about
   * amounts is read, because there is nothing about amounts to read - that
   * is the whole design, not a precaution.
   *
   * Refuses the WHOLE basket if any line is unsellable, rather than quietly
   * dropping it. A partial order charges less than the customer expected and
   * grants less than they think they bought, and they find out at the moment
   * they try to open the workbook that is missing.
   */
  async function quote(request: QuoteRequest): Promise<Quote> {
    const requested = request.currency ?? 'USD';

    if (request.productIds.length === 0) {
      throw new OrderError('ISK-ORD-400', 'Nothing to buy.');
    }

    /*
     * Checked rather than assumed. src/lib/money.ts types Currency as the
     * single value 'USD' today, so accepting a currency argument and then
     * hardcoding USD in the arithmetic - which is what this function did
     * when first written - would quietly price a EUR basket in dollars.
     *
     * The parameter stays because the database already stores a currency
     * per price row and the shape should not change when a second one is
     * added. Until then, anything else is refused out loud.
     */
    if (requested !== 'USD') {
      throw new OrderError(
        'ISK-ORD-422',
        `We do not sell in ${requested} yet.`,
      );
    }
    const currency: Currency = 'USD';

    const wanted = [...new Set(request.productIds)];
    const lines = await pricing.findPurchasableLines(wanted, currency);

    if (lines.length !== wanted.length) {
      const found = new Set(lines.map((l) => l.productId));
      const missing = wanted.filter((id) => !found.has(id));
      throw new OrderError('ISK-ORD-404', `Not on sale: ${missing.join(', ')}`);
    }

    /*
     * Summed as integers through src/lib/money.ts. Never with `+` on
     * decimals - 0.1 + 0.2 is not 0.3 in binary floating point, and a cent
     * lost per line is a cent the database's total check will catch and
     * nobody will be able to explain.
     */
    const subtotal = sum(
      lines.map((line) => money(line.unitAmountCents, currency)),
      currency,
    );

    /*
     * Both zero for now, and present rather than omitted so the shape does
     * not change when they stop being zero. Coupons arrive later in this
     * phase; tax is Stripe's job under Managed Payments (blueprint section
     * 11), which makes Stripe the merchant of record and leaves us recording
     * what it collected rather than computing it.
     */
    const discount = zero(currency);
    const tax = zero(currency);

    /*
     * subtotal - discount + tax, through the money helpers rather than by
     * hand, and in exactly the order the database's `orders_total_adds_up`
     * check expects. The two must agree or every insert is refused.
     */
    const total = sum([subtract(subtotal, discount), tax], currency);

    return { lines, currency, subtotal, discount, tax, total };
  }

  return {
    quote,

    /**
     * Create the pending order a Checkout Session will be attached to.
     *
     * Prices come from `quote`, so a caller cannot pass amounts in even by
     * mistake. The order exists BEFORE the Stripe session because the
     * session carries `metadata.orderId` as the webhook's way home.
     */
    async createPending(input: {
      userId: string | null;
      email: string;
      productIds: readonly string[];
      currency?: string | undefined;
    }): Promise<OrderRow> {
      const priced = await quote({
        productIds: input.productIds,
        currency: input.currency,
      });

      const items: NewOrderItem[] = priced.lines.map((line) => ({
        productId: line.productId,
        priceId: line.priceId,
        unitAmountCents: line.unitAmountCents,
        /* Always 1 for a digital workbook; see the schema's note. */
        quantity: 1,
      }));

      return repository.create({
        userId: input.userId,
        email: input.email,
        currency: priced.currency,
        subtotalCents: priced.subtotal.amountCents,
        discountCents: priced.discount.amountCents,
        taxCents: priced.tax.amountCents,
        totalCents: priced.total.amountCents,
        items,
      });
    },

    /** Write Stripe's session id back. False if the order has moved on. */
    attachCheckoutSession(orderId: string, sessionId: string) {
      return repository.attachCheckoutSession(orderId, sessionId);
    },

    /**
     * Apply a status change, if the lifecycle permits it.
     *
     * Two gates, and they answer different questions:
     *
     *   canTransition          is this move legal at all?
     *   compare-and-set        did anyone else get there first?
     *
     * An illegal move throws, because it means a caller has misread the
     * lifecycle and the sooner that surfaces the better. A LOST RACE returns
     * false, because that is the ordinary outcome of Stripe delivering the
     * same event twice and the correct response is to do nothing.
     */
    async transition(
      orderId: string,
      to: OrderStatus,
      fields: { stripePaymentIntentId?: string } = {},
    ): Promise<boolean> {
      const order = await repository.findById(orderId);
      if (!order) return false;

      /*
       * Already there. Not an error: this is what a redelivered webhook
       * looks like, and the caller wants "nothing to do", not an exception.
       */
      if (order.status === to) return false;

      if (!canTransition(order.status, to)) {
        throw new OrderError(
          'ISK-ORD-409',
          `An order cannot go from ${order.status} to ${to}.`,
        );
      }

      return repository.transitionStatus(orderId, order.status, to, fields);
    },

    /**
     * Mark an order paid, given the Stripe session that paid for it.
     *
     * The webhook's main path. Looks the order up by session id rather than
     * taking an order id, because that is what the Stripe event carries and
     * one less thing to trust from a payload.
     *
     * Returns the order when this call is the one that moved it, and null
     * when there was nothing to do - no such session, or already paid. The
     * caller grants entitlements only on a non-null result, so a redelivered
     * event cannot grant twice.
     */
    async markPaidBySession(
      sessionId: string,
      paymentIntentId: string,
    ): Promise<OrderRow | null> {
      const order = await repository.findByCheckoutSessionId(sessionId);
      if (!order) return null;
      if (order.status !== 'pending') return null;

      const moved = await repository.transitionStatus(
        order.id,
        'pending',
        'paid',
        { stripePaymentIntentId: paymentIntentId },
      );

      return moved ? await repository.findById(order.id) : null;
    },

    /** One order, only for the person who placed it. */
    getOwned(orderId: string, userId: string) {
      return repository.findOwnedById(orderId, userId);
    },

    /**
     * One order by Stripe session, for a caller with no user.
     *
     * The webhook's read. Unscoped on purpose - Stripe is the caller and
     * there is no signed-in person - which is exactly why it is named
     * differently from `getOwnedBySession` sitting beside it. Two lookups
     * that differ only in a WHERE clause are easy to pick wrongly, so the
     * names say who each is for rather than leaving an optional argument
     * to decide something this important.
     */
    getBySession(sessionId: string) {
      return repository.findByCheckoutSessionId(sessionId);
    },

    /** One order by Stripe session, only for the person who placed it. */
    getOwnedBySession(sessionId: string, userId: string) {
      return repository.findOwnedByCheckoutSessionId(sessionId, userId);
    },

    /**
     * One order by Stripe PaymentIntent. The refund path's only way in.
     *
     * Server-side only by design: there is no owned variant of this,
     * because no visitor ever supplies a payment intent id. It arrives
     * from a signed Stripe event or not at all.
     */
    getByPaymentIntent(paymentIntentId: string) {
      return repository.findByPaymentIntentId(paymentIntentId);
    },

    /** The account page's list. Newest first, no line items. */
    listForUser(userId: string) {
      return repository.listForUser(userId);
    },

    /**
     * The same list with the products named, for receipts and the account
     * pages. `limit` is required - see the repository for why an unbounded
     * order history is a page that decays.
     */
    listForUserWithItems(userId: string, limit: number) {
      return repository.listForUserWithItems(userId, limit);
    },

    /** Abandoned checkouts, for the expiry sweep and reconciliation. */
    listStalePending(minutes = 60) {
      return repository.listStalePending(minutes);
    },
  };
}
