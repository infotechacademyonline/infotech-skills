/**
 * prices.ts
 * What a product costs. One row per currency, per interval, per revision.
 * Called by: src/db/schema/index.ts, checkout session creation, product pages.
 *
 * Blueprint section 10, and the working rule that matters most in this file:
 * prices are read from our database and never trusted from the browser. A
 * price arriving in a request body is a number an attacker chose.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { primaryId, timestamps } from './_columns';
import { priceInterval } from './_enums';
import { products } from './catalog';
import { plans } from './plans';

/* Defined in _enums.ts, which plans.ts also reads; re-exported here
   because this is where readers expect to find it. */
export { priceInterval } from './_enums';

/**
 * A price is a separate row rather than a column on products because a
 * product's price is not one fact. It varies by currency, it changes over
 * time, and old values must stay readable: an order placed last March has to
 * remain explicable at the price it was actually sold for.
 *
 * So prices are never edited in place. A change deactivates the old row and
 * inserts a new one, and `orders` will point at the exact price row used.
 */
export const prices = pgTable(
  'prices',
  {
    id: primaryId(),

    /*
     * Nullable now that `plans` exists, as the note here used to
     * promise: a price belongs to a workbook OR to a membership plan,
     * and the check below says exactly one. Nullable without that check
     * would allow a price belonging to nothing, which is a row no
     * reader could price anything from.
     */
    productId: uuid('product_id').references(() => products.id, {
      onDelete: 'restrict',
    }),

    /**
     * The membership plan this price is for.
     *
     * `restrict` for the same reason as products: a plan with a price
     * somebody paid is not something to delete out from under the
     * order that references it. Plans go inactive instead.
     */
    planId: uuid('plan_id').references(() => plans.id, {
      onDelete: 'restrict',
    }),

    /**
     * The matching price in Stripe. Null until the product is wired up there.
     *
     * We keep our own row as the source of truth and treat Stripe's id as a
     * pointer outward, not the other way round. That way the shop still
     * renders a price when Stripe is unreachable.
     */
    stripePriceId: text('stripe_price_id'),

    /**
     * Whole cents, as an integer. Never a decimal, and never a float.
     *
     * src/lib/money.ts exists for the arithmetic, and its tests show why:
     * 0.1 + 0.2 is not 0.3 in binary floating point, and a 30% discount on
     * $56.55 produced 56.550000000000004. A cent is the smallest thing we
     * ever need, so a cent is the unit we store. $29.00 is 2900.
     */
    amountCents: integer('amount_cents').notNull(),

    /**
     * What the workbook used to cost, shown struck through beside the
     * price. Optional, and null for almost everything.
     *
     * Stored on the price rather than the product because it belongs to
     * this particular price: prices are append-only here, so when one is
     * superseded the claim "was $49" goes inactive with the row that made
     * it, instead of outliving the sale it described.
     *
     * Nothing enforces that it is higher than amount_cents. A strike-
     * through under the real price is a lie worth refusing, so the check
     * belongs where the number is entered and can be explained.
     */
    compareAtCents: integer('compare_at_cents'),

    /** ISO 4217, beside the amount. 2900 is meaningless without it. */
    currency: char('currency', { length: 3 }).notNull().default('USD'),

    interval: priceInterval('interval').notNull().default('one_time'),

    /** Superseded prices stay for history and go inactive, never deleted. */
    active: boolean('active').notNull().default(true),

    ...timestamps,
  },
  (t) => [
    index('prices_product_id_idx').on(t.productId),

    /*
     * Two of our rows must never claim the same Stripe price. Postgres treats
     * nulls as distinct in a unique index, so the many not-yet-wired rows
     * with a null id do not collide.
     */
    uniqueIndex('prices_stripe_price_id_key').on(t.stripePriceId),

    /*
     * One active price per product, currency and interval. Without this,
     * "the price" becomes ambiguous and checkout silently picks a row.
     */
    uniqueIndex('prices_one_active_idx')
      .on(t.productId, t.currency, t.interval)
      .where(sql`${t.active}`),

    /* A negative price would pay the customer. */
    check('prices_amount_non_negative', sql`${t.amountCents} >= 0`),

    /* Catches 'usd' and 'US' before they reach Stripe. */
    check('prices_currency_is_iso', sql`${t.currency} ~ '^[A-Z]{3}$'`),

    /*
     * Exactly one owner. num_nonnulls counts the arguments that are not
     * null, so this refuses both a price belonging to nothing and a
     * price claiming to be for a workbook AND a plan at once - the
     * second of which would make "what did this buy?" unanswerable.
     */
    check(
      'prices_belong_to_one_thing',
      sql`num_nonnulls(${t.productId}, ${t.planId}) = 1`,
    ),

    index('prices_plan_id_idx').on(t.planId),

    /*
     * The plan-side twin of prices_one_active_idx. Without it two
     * active monthly prices could exist for one plan and the pricing
     * page would silently pick whichever came back first.
     */
    uniqueIndex('prices_one_active_plan_idx')
      .on(t.planId, t.currency, t.interval)
      .where(sql`${t.active}`),
  ],
);
