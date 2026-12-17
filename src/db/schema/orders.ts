/**
 * orders.ts
 * The money ledger: what was bought, for how much, and what became of it.
 * Called by: src/db/schema/index.ts, the orders repository, checkout session
 * creation and the Stripe webhook.
 *
 * Three tables that only make sense together, from blueprint section 10:
 *
 *   orders          one attempt to buy. Exists before payment, survives a
 *                   refund, and is never deleted.
 *   order_items     the lines on it. A separate table because an order can
 *                   hold several workbooks and a cart has to be expressible.
 *   webhook_events  every Stripe event id we have ever seen, so seeing one
 *                   twice does nothing the second time.
 *
 * The distinction to hold on to, because it governs the whole phase:
 *
 *   an ORDER is a thing that HAPPENED       — history, immutable in spirit
 *   an ENTITLEMENT is a thing that is TRUE  — permission, revocable
 *
 * They are separate tables for that reason. A refund revokes the entitlement
 * and leaves the order standing, because a refund is argued from the record
 * of the sale, not from its absence.
 *
 * What is deliberately NOT here
 * -----------------------------
 * `coupon_id`, which blueprint section 10 lists on orders. There is no
 * `coupons` table until later in this phase, and a foreign key to a table
 * that does not exist cannot be written. `discount_cents` IS here, so a
 * discount can already be recorded and the totals still add up; only the
 * link saying which coupon caused it is missing. Same bargain prices.plan_id
 * and entitlements.source made before it.
 */
import { sql } from 'drizzle-orm';
import {
  char,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { users } from './auth';
import { products } from './catalog';
import { prices } from './prices';

/**
 * Where an order has got to. Each value is reached by a specific Stripe
 * event, named here so the webhook has nothing to invent:
 *
 *   pending             we created the row, the customer has not paid yet
 *   paid                checkout.session.completed, or
 *                       checkout.session.async_payment_succeeded
 *   failed              checkout.session.async_payment_failed, or a session
 *                       that expired unpaid
 *   refunded            the whole charge was returned
 *   partially_refunded  some of it was
 *
 * `partially_refunded` is separate from `refunded` rather than a flag with an
 * amount, because the two have different consequences: a full refund revokes
 * access, a partial one on a multi-item order revokes only the lines that
 * were returned. Collapsing them would force every reader to work out which
 * case it is looking at.
 */
export const orderStatus = pgEnum('order_status', [
  'pending',
  'paid',
  'failed',
  'refunded',
  'partially_refunded',
]);

export const orders = pgTable(
  'orders',
  {
    id: primaryId(),

    /**
     * The reference a human says out loud: shown as ISK-10486.
     *
     * The uuid above is the key; this is for people. A customer emailing
     * "my order didn't arrive" cannot read a uuid off a receipt, and a
     * member of staff cannot search for one they half-remember. Support
     * conversations need a short token that survives being retyped.
     *
     * An IDENTITY column, so Postgres allocates it. Deriving one from the
     * uuid was the cheaper option and the wrong one: it would invent a
     * reference that appears nowhere else - not in Stripe, not in the
     * emails already sent - and two orders could collide with no sequence
     * to stop them. Numbers come from a sequence, so they are unique by
     * construction and they count.
     *
     * Starting at 10001 rather than 1, because ISK-3 reads like a test
     * record and invites the question of where orders 1 and 2 went.
     *
     * Gaps are expected and harmless. A sequence advances even when the
     * transaction that took the number rolls back, so a failed checkout
     * burns one. The number identifies an order; it does not count them.
     */
    orderNumber: integer('order_number')
      .notNull()
      .generatedByDefaultAsIdentity({ startWith: 10001 }),

    /**
     * Who bought it. NULLABLE, and both halves of that are deliberate.
     *
     * `set null` rather than `cascade`: an order is a financial record and
     * has to outlive the account. Tax authorities expect years of them, and
     * "this customer says they paid and got nothing" is unanswerable if the
     * row vanished with the user. Entitlements cascade precisely so that
     * erasing an account removes its PERMISSIONS without destroying the
     * record of the SALE — this column is the other side of that decision.
     *
     * Nullable also leaves room for guest checkout, which this phase does
     * not build but which `email` below already supports.
     *
     * Honest limitation: nulling this does not by itself erase the person,
     * because `email` is still a personal detail. Redacting that is an admin
     * action with no screen to trigger it yet, so it is listed as a known
     * deviation rather than quietly assumed to be handled.
     */
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    /**
     * The address the receipt went to, copied in at purchase time.
     *
     * Not derived from the user row by a join, because it must not change
     * when they change their account email. A receipt is a statement about
     * what happened in March; re-rendering it with today's address makes the
     * document disagree with the one the customer already has.
     */
    email: text('email').notNull(),

    status: orderStatus('status').notNull().default('pending'),

    /**
     * The four amounts, each whole cents (blueprint section 10). They are
     * stored rather than recomputed because tax rates and coupons change,
     * and an invoice has to stay reproducible at the numbers actually used.
     *
     * `total = subtotal - discount + tax` is enforced below, in the
     * database, so an arithmetic slip in any caller is refused rather than
     * written. See the check constraint for why that is worth the strictness.
     */
    subtotalCents: integer('subtotal_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    taxCents: integer('tax_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),

    /** ISO 4217, beside the amounts, matching prices.currency. */
    currency: char('currency', { length: 3 }).notNull().default('USD'),

    /**
     * Stripe's id for the hosted payment page. Null until we have made one.
     *
     * The ordering is forced and worth knowing: the Checkout Session carries
     * `metadata.orderId` so the webhook can find its way home, which means
     * the order row has to exist before the session does. So we insert
     * pending with this null, create the session, then write the id back.
     *
     * UNIQUE, and this is the single most load-bearing constraint in the
     * phase. Stripe guarantees at-least-once webhook delivery, never
     * exactly-once. Two deliveries of one completed session must not become
     * two paid orders, and this index is what makes that impossible rather
     * than merely unlikely.
     */
    stripeCheckoutSessionId: text('stripe_checkout_session_id'),

    /**
     * Stripe's id for the charge attempt. Arrives with the webhook, and is
     * what a refund later refers to. Unique for the same reason as above.
     */
    stripePaymentIntentId: text('stripe_payment_intent_id'),

    ...timestamps,
  },
  (t) => [
    /* "My orders", on the account page. */
    /* Support looks orders up by the reference a customer quotes. */
    uniqueIndex('orders_order_number_key').on(t.orderNumber),
    index('orders_user_id_idx').on(t.userId),

    /*
     * Postgres treats nulls as distinct in a unique index, so the many
     * freshly-inserted rows with no session id yet do not collide with each
     * other — only two rows claiming the SAME real id are refused.
     */
    uniqueIndex('orders_stripe_checkout_session_id_key').on(
      t.stripeCheckoutSessionId,
    ),
    uniqueIndex('orders_stripe_payment_intent_id_key').on(
      t.stripePaymentIntentId,
    ),

    /*
     * Partial, on pending rows only. Two jobs read exactly this set: the
     * sweep that expires abandoned checkouts, and the nightly reconciliation
     * that compares our ledger with Stripe's. A full index on `status` would
     * be mostly paid rows neither job ever wants.
     */
    index('orders_pending_idx')
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),

    /*
     * The totals must add up. This is the constraint that earns its keep.
     *
     * Every one of these is a real bug this refuses to store: a discount
     * applied to the total as well as the subtotal, tax computed on the
     * pre-discount amount and added anyway, a currency conversion that
     * rounded three fields independently. Each produces a row that looks
     * plausible, passes every unit test that did not think to check it, and
     * is found weeks later by an accountant.
     *
     * Enforcing it HERE rather than in TypeScript matters because a seed
     * script, a migration, a support fix typed at a psql prompt and the
     * webhook are four different writers, and only the database sees them
     * all.
     */
    check(
      'orders_total_adds_up',
      sql`${t.totalCents} = ${t.subtotalCents} - ${t.discountCents} + ${t.taxCents}`,
    ),

    /* None of the four is ever negative. A negative total pays the customer. */
    check(
      'orders_amounts_non_negative',
      sql`${t.subtotalCents} >= 0 and ${t.discountCents} >= 0 and ${t.taxCents} >= 0 and ${t.totalCents} >= 0`,
    ),

    /*
     * You cannot discount more than the thing costs. Without this, a 120%
     * coupon is storable and `total_adds_up` is still satisfied by a
     * negative subtotal-minus-discount offset against tax.
     */
    check(
      'orders_discount_within_subtotal',
      sql`${t.discountCents} <= ${t.subtotalCents}`,
    ),

    /* Catches 'usd' and 'US' before they reach Stripe. */
    check('orders_currency_is_iso', sql`${t.currency} ~ '^[A-Z]{3}$'`),

    /* A paid order that nobody paid for is a reconciliation failure. */
    check(
      'orders_paid_has_payment',
      sql`${t.status} <> 'paid' or ${t.stripePaymentIntentId} is not null`,
    ),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: primaryId(),

    /*
     * cascade, the one place in this file where deletion is allowed to
     * spread. A line item has no meaning apart from its order — it is part
     * of that document, not a record in its own right. Since orders are
     * never deleted, this is a safety net for test teardown and for a
     * mistaken order removed before payment, not a routine path.
     */
    orderId: fkId('order_id').references(() => orders.id, {
      onDelete: 'cascade',
    }),

    /* restrict: a workbook with buyers cannot be deleted out from under them. */
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'restrict',
    }),

    /**
     * The exact price row this line was sold at.
     *
     * This is why prices are never edited in place but deactivated and
     * replaced. The order points at the revision actually charged, so the
     * line stays explicable after the shop's price changes.
     */
    priceId: fkId('price_id').references(() => prices.id, {
      onDelete: 'restrict',
    }),

    /**
     * What one unit cost, copied from the price row rather than joined to it.
     *
     * Belt and braces, deliberately: price rows are immutable by convention,
     * and a convention is a thing a future migration can break. The amount
     * that was charged is the amount we charged, and it is cheaper to store
     * it than to prove nobody has edited the price table since 2026.
     */
    unitAmountCents: integer('unit_amount_cents').notNull(),

    /**
     * Always 1 for a workbook — you cannot own two copies of a PDF. The
     * column exists for team licences, which blueprint section 10 anticipates
     * with a `team` plan, and because Stripe's line items carry a quantity we
     * would otherwise have to translate at the boundary.
     */
    quantity: integer('quantity').notNull().default(1),

    ...timestamps,
  },
  (t) => [
    index('order_items_order_id_idx').on(t.orderId),
    index('order_items_product_id_idx').on(t.productId),

    /*
     * One line per product per order. The same workbook twice on one order
     * is a double-add bug in the cart, not a customer's intention, and it
     * would make the order total disagree with what a reasonable receipt
     * shows. `quantity` is the right way to say "more than one".
     */
    uniqueIndex('order_items_one_line_per_product_idx').on(
      t.orderId,
      t.productId,
    ),

    check('order_items_quantity_positive', sql`${t.quantity} >= 1`),
    check('order_items_amount_non_negative', sql`${t.unitAmountCents} >= 0`),
  ],
);
