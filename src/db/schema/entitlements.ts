/**
 * entitlements.ts
 * Who may access what, why, and until when.
 * Called by: src/db/schema/index.ts, the entitlements repository, and later
 * the download route, the web reader and the Stripe webhook.
 *
 * This is the table the whole application turns on. Every question the store
 * ever asks a visitor reduces to one row lookup here:
 *
 *   "is this person entitled to this product?"
 *
 * Downloads check it. The reader checks it. Video playback will check it.
 * Nothing else decides access, and that is the point - one table means one
 * place to get it right, and one place to audit when somebody claims they
 * paid and cannot read their workbook.
 *
 * The shape of a row, from the plan: user X may access product Y, because of
 * Z, until date D, at access level `download` or `read_online`.
 *
 *   bought a workbook   -> access download, ends_at null (forever)
 *   joined a membership -> access read_online, ends_at the period end
 *
 * What is deliberately NOT here yet
 * --------------------------------
 * The "because of Z" is an enum, not a foreign key. `orders` and
 * `subscriptions` do not exist until phase 3, and a column referencing a
 * table that is not there cannot be written at all. prices.product_id
 * carries the same note for the same reason. When those tables land, the
 * enum stays (it is the cheap answer to "why does this person have this")
 * and nullable order_id / subscription_id columns join it.
 */
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { users } from './auth';
import { products } from './catalog';
import { orders } from './orders';

/**
 * How much access a grant gives.
 *
 * `download` is strictly more than `read_online`: a file you keep versus a
 * file you may look at while you are paying. Membership gives the lesser one
 * on purpose - it is the difference between renting and owning, and it is
 * why a lapsed member loses the workbook but a buyer never does.
 *
 * These are separate levels rather than a boolean because the reader and the
 * download route ask different questions, and a boolean would force one of
 * them to guess.
 */
export const entitlementAccess = pgEnum('entitlement_access', [
  'download',
  'read_online',
]);

/**
 * Why the grant exists.
 *
 * Not decoration - it decides what happens when something changes. A refund
 * revokes a `purchase`. A cancelled membership expires every `membership`
 * row. A `manual` grant is support or marketing giving somebody a copy, and
 * must survive both of those sweeps, which it cannot do if we cannot tell it
 * apart from a purchase.
 */
export const entitlementSource = pgEnum('entitlement_source', [
  'purchase',
  'membership',
  'manual',
]);

export const entitlements = pgTable(
  'entitlements',
  {
    id: primaryId(),

    /*
     * cascade, and this one is a real decision rather than a default.
     *
     * An entitlement is live permission, not history. It says what somebody
     * may do right now, and it means nothing at all without the person -
     * a grant belonging to a deleted account is an orphan that every query
     * then has to remember to exclude.
     *
     * The history lives elsewhere. `orders` will record what was bought, for
     * how much, and when, and that is what an invoice or a dispute is argued
     * from. So erasing an account may take its permissions with it without
     * destroying the record of the sale.
     *
     * The alternative, `restrict`, would block deleting a user until their
     * grants were removed by hand. That turns a right-to-erasure request
     * into a multi-step procedure somebody has to get right under time
     * pressure, and buys nothing we do not already have in orders.
     */
    userId: fkId('user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),

    /*
     * restrict, for the opposite reason, and matching prices.product_id.
     *
     * Products are soft-deleted (deleted_at), never removed, precisely so a
     * workbook somebody bought in 2026 is still nameable in 2030. If a hard
     * delete is ever attempted anyway, this stops it rather than quietly
     * taking paid-for access down with it.
     */
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'restrict',
    }),

    access: entitlementAccess('access').notNull(),
    source: entitlementSource('source').notNull(),

    /**
     * The order that caused this grant, which is blueprint section 10's
     * `source_id` for the `purchase` case. Null for `membership` and
     * `manual`, which have no order behind them.
     *
     * The column this file's header promised when `orders` arrived. It earns
     * its place at refund time: "revoke everything this order granted" is
     * one query with it, and guesswork without it — matching on user,
     * product and a timestamp window, which gets the wrong row the second
     * somebody buys the same workbook twice.
     *
     * restrict, because an order with live grants hanging off it must not be
     * deletable. Orders are never deleted anyway; this makes that structural
     * rather than a habit.
     *
     * Enforced from 3.3 by `entitlements_purchase_has_order` below: a grant
     * whose source is `purchase` must name the order that paid for it. The
     * check waited for the webhook because until then every caller passed
     * null, and a constraint nothing can satisfy is just a broken test
     * suite wearing the costume of rigour.
     */
    orderId: uuid('order_id').references(() => orders.id, {
      onDelete: 'restrict',
    }),

    /**
     * When access ends. NULL means never.
     *
     * Nullable rather than a far-future date because "forever" and "until
     * Tuesday" are different kinds of fact, and encoding forever as the year
     * 9999 invites somebody to compare dates and get a surprise. NULL cannot
     * be mistaken for a deadline.
     */
    endsAt: timestamp('ends_at', { withTimezone: true }),

    /**
     * When the grant was taken back, and why it is not a DELETE.
     *
     * Refunds, chargebacks and fraud all have to remove access immediately.
     * Deleting the row would do that and destroy the only evidence the grant
     * ever existed - so the next person asking "why can this account not
     * read the thing it paid for" has nothing to read.
     *
     * So revocation is a timestamp, and every access check has to say
     * `revoked_at is null`. That is the cost, and it is the same bargain
     * products made with deleted_at.
     */
    revokedAt: timestamp('revoked_at', { withTimezone: true }),

    ...timestamps,
  },
  (t) => [
    /* "Everything in my library", the commonest query this table serves. */
    index('entitlements_user_id_idx').on(t.userId),

    /* "Who has access to this product", for support and for admin. */
    index('entitlements_product_id_idx').on(t.productId),

    /* "Revoke everything this order granted", the refund path. */
    index('entitlements_order_id_idx').on(t.orderId),

    /*
     * One LIVE grant per user, product and access level.
     *
     * Partial, on `revoked_at is null`, so revoked rows accumulate as
     * history without blocking a fresh grant - somebody refunded in March
     * can buy the same workbook again in June.
     *
     * This is also a real safety net rather than tidiness. Stripe delivers
     * webhooks more than once; it promises at-least-once, not exactly-once.
     * A retried `checkout.session.completed` that tried to insert a second
     * identical grant hits this index and fails loudly, instead of leaving
     * two rows that disagree about when access ends.
     *
     * Note what it does NOT forbid: the same user holding `download` from a
     * purchase and `read_online` from a membership for one product. Those
     * are different levels and genuinely coexist.
     */
    uniqueIndex('entitlements_one_live_idx')
      .on(t.userId, t.productId, t.access)
      .where(sql`${t.revokedAt} is null`),

    /*
     * A grant that expired before it was created is a bug upstream - a
     * membership period computed with the wrong sign, a timezone mistake.
     * Cheaper to refuse the row than to debug the support ticket.
     */
    check(
      'entitlements_ends_after_start',
      sql`${t.endsAt} is null or ${t.endsAt} > ${t.createdAt}`,
    ),

    /**
     * A purchase must say which order bought it.
     *
     * The column has existed since 3.1; this is the rule that makes it
     * trustworthy. Without it `order_id` is merely usually populated, and
     * "usually" is useless at refund time: "revoke everything this order
     * granted" silently misses the rows where somebody forgot to pass it,
     * and the customer keeps access to a workbook they have been refunded
     * for. A column that is null in 1% of rows cannot be the basis of a
     * money-handling query.
     *
     * Only `purchase` is constrained. A `membership` grant comes from a
     * subscription period and a `manual` one from support or marketing;
     * neither has an order, and forcing one would mean inventing fake
     * orders to satisfy a check - which is how a constraint stops meaning
     * anything.
     */
    check(
      'entitlements_purchase_has_order',
      sql`${t.source} <> 'purchase' or ${t.orderId} is not null`,
    ),
  ],
);
