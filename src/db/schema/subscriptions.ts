/**
 * subscriptions.ts
 * Who is subscribed, to what, and until when.
 *
 * This is the record Stripe's webhooks write to and the reader asks.
 * It exists because entitlements alone cannot answer "is this person a
 * member?" - entitlements say what somebody may open, one row per
 * workbook, and nothing in them says why the permission should end on
 * the 14th of next month or who to stop charging.
 *
 * Stripe is the authority on the money; this table is our copy of the
 * answer, kept current by webhooks. Every field here is something a
 * page has to render or a sweep has to act on without a round trip to
 * Stripe - because a storefront that cannot say whether you are a
 * member while Stripe is slow is a storefront that is down.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { users } from './auth';
import { plans } from './plans';

/**
 * Stripe's own subscription statuses, spelled Stripe's way.
 *
 * Same reasoning as price_interval: a vocabulary that matches the
 * provider's has nothing to translate at the boundary, and a mismatch
 * there is a bug nobody sees until somebody's access is wrong.
 *
 * `paused` is Stripe's too but is not used here - pausing is a feature
 * nobody has asked for, and a status we never set is a branch every
 * reader has to handle for no reason.
 */
export const subscriptionStatus = pgEnum('subscription_status', [
  /* Checkout started, first payment not through yet. Grants nothing. */
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  /* Payment failed; Stripe is retrying. Access continues - see below. */
  'past_due',
  'canceled',
  'unpaid',
]);

/**
 * The statuses that mean "this person may read".
 *
 * past_due is deliberately included. A card that expires on the 3rd
 * should not lock somebody out of the thing they have paid for every
 * month for a year while Stripe retries over the next week; Stripe
 * moves the subscription to `unpaid` or `canceled` when it gives up,
 * and that is the moment access should stop. Cutting access at the
 * first failed charge punishes the customer for their bank's timing.
 */
export const ACTIVE_SUBSCRIPTION_STATUSES = [
  'trialing',
  'active',
  'past_due',
] as const;

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: primaryId(),

    /*
     * set null, matching orders rather than entitlements.
     *
     * A subscription is a billing record: it says money was taken, on
     * what terms. Erasing an account should not erase the fact that it
     * was charged, any more than deleting a customer should delete
     * their invoices. The entitlements the subscription granted DO
     * cascade away with the user, which is the right split - the
     * permission is about the person, the billing record is about the
     * money.
     */
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    /* restrict: a plan somebody is subscribed to is not deletable. */
    planId: fkId('plan_id').references(() => plans.id, {
      onDelete: 'restrict',
    }),

    /**
     * Stripe's id for the subscription. The key every webhook arrives
     * carrying, so it is how we find this row again.
     */
    stripeSubscriptionId: text('stripe_subscription_id').notNull(),

    /**
     * Stripe's id for the customer.
     *
     * Kept because the billing portal needs it, and because a
     * subscription event sometimes identifies the person only this
     * way. Not on `users`: a customer belongs to a Stripe account, and
     * putting it on the user implies there is exactly one for ever.
     */
    stripeCustomerId: text('stripe_customer_id').notNull(),

    status: subscriptionStatus('status').notNull(),

    /**
     * When the paid-for period runs out.
     *
     * This is what membership entitlements get as their ends_at, so a
     * lapsed renewal expires access on its own even if we never hear
     * another word from Stripe. A system that only revokes on an event
     * it might miss is a system that gives away the catalogue.
     */
    currentPeriodEnd: timestamp('current_period_end', {
      withTimezone: true,
    }),

    /** They have cancelled, but the paid period has not run out yet. */
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),

    /** When it actually ended, for the record. */
    endedAt: timestamp('ended_at', { withTimezone: true }),

    ...timestamps,
  },
  (t) => [
    /*
     * One row per Stripe subscription. The webhook upserts against
     * this, which is what makes a redelivered event a no-op instead of
     * a second subscription for the same person.
     */
    uniqueIndex('subscriptions_stripe_id_key').on(t.stripeSubscriptionId),

    index('subscriptions_user_id_idx').on(t.userId),
    index('subscriptions_customer_id_idx').on(t.stripeCustomerId),

    /*
     * At most one live subscription per person. Without it, a
     * double-submitted checkout bills somebody twice a month for the
     * same thing and nothing notices until they write in.
     */
    /*
     * The status list is repeated here as literal SQL because a
     * partial index has to be a constant expression - it cannot read
     * ACTIVE_SUBSCRIPTION_STATUSES above. The two must stay in step:
     * adding a status to the constant without adding it here would
     * let a second live subscription through for one person.
     */
    uniqueIndex('subscriptions_one_live_per_user_idx')
      .on(t.userId)
      .where(sql`${t.status} in ('trialing', 'active', 'past_due')`),

    check(
      'subscriptions_stripe_id_not_blank',
      sql`length(trim(${t.stripeSubscriptionId})) > 0`,
    ),
  ],
);
