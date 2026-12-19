/**
 * plans.ts
 * What somebody subscribes to: monthly or yearly membership.
 *
 * Blueprint section 10, and the note left in prices.ts when there was
 * nothing yet to point at. A plan is deliberately thin - it is a thing
 * a price can hang off, and the price is where the money lives, for
 * the same reason a workbook's price is a separate row: a plan's price
 * is not one fact, it changes, and old values have to stay readable so
 * a subscription taken out last March remains explicable.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, timestamps } from './_columns';
import { priceInterval } from './_enums';

export const plans = pgTable(
  'plans',
  {
    id: primaryId(),

    /** Stable, and used in URLs and seeds: 'monthly', 'yearly'. */
    slug: text('slug').notNull(),

    /** What the storefront calls it: "Monthly", "Yearly". */
    name: text('name').notNull(),

    /**
     * How often it bills. Shares the enum with product prices rather
     * than declaring its own, so 'month' means the same thing on both
     * sides of a join - and so Stripe's vocabulary stays untranslated.
     *
     * 'one_time' is accepted by the type but refused by the check
     * below: a plan that bills once is a product.
     */
    interval: priceInterval('interval').notNull(),

    /** The line under the name on the pricing page. */
    tagline: text('tagline'),

    /**
     * Whether it is on sale. Not a delete: a plan somebody is still
     * subscribed to has to keep existing, so withdrawing one means
     * switching this off, exactly as a withdrawn workbook keeps its
     * row.
     */
    isActive: boolean('is_active').notNull().default(false),

    sortOrder: integer('sort_order').notNull().default(0),

    ...timestamps,
  },
  (t) => [
    uniqueIndex('plans_slug_key').on(t.slug),
    check(
      'plans_interval_is_recurring',
      sql`${t.interval} in ('month', 'year')`,
    ),
    check('plans_slug_not_blank', sql`length(trim(${t.slug})) > 0`),
  ],
);
