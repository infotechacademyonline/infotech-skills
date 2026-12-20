/**
 * subscriptions.repository.ts
 * Reading and writing our copy of what Stripe knows about memberships.
 * Called by: the webhook service, the storefront, and the account page.
 *
 * Every write here is an upsert keyed on Stripe's subscription id. That
 * is not tidiness - Stripe redelivers events, delivers them out of
 * order, and sends several that describe the same state. A handler
 * built on "insert the new one" produces duplicates under exactly the
 * conditions it is most likely to meet; one built on "make the row
 * match what this event says" converges on the right answer however
 * many times it runs and in whatever order.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  ACTIVE_SUBSCRIPTION_STATUSES,
  plans,
  products,
  subscriptions,
} from '@/db/schema';

export type SubscriptionStatus =
  (typeof subscriptions.status.enumValues)[number];

export interface SubscriptionRow {
  id: string;
  userId: string | null;
  planId: string;
  planSlug: string;
  planName: string;
  stripeSubscriptionId: string;
  stripeCustomerId: string;
  status: SubscriptionStatus;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

/** Does this status mean the person may read? */
export function grantsAccess(status: SubscriptionStatus): boolean {
  return (ACTIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(status);
}

export function createSubscriptionsRepository(db: Db) {
  const columns = {
    id: subscriptions.id,
    userId: subscriptions.userId,
    planId: subscriptions.planId,
    planSlug: plans.slug,
    planName: plans.name,
    stripeSubscriptionId: subscriptions.stripeSubscriptionId,
    stripeCustomerId: subscriptions.stripeCustomerId,
    status: subscriptions.status,
    currentPeriodEnd: subscriptions.currentPeriodEnd,
    cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
  };

  return {
    async getByStripeId(
      stripeSubscriptionId: string,
    ): Promise<SubscriptionRow | null> {
      const [row] = await db
        .select(columns)
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .where(eq(subscriptions.stripeSubscriptionId, stripeSubscriptionId));
      return row ?? null;
    },

    /**
     * The person's live membership, if they have one.
     *
     * Ordered newest first even though the partial unique index allows
     * only one live row: if that index is ever relaxed, this returns
     * the current one rather than an arbitrary one.
     */
    async getLiveForUser(userId: string): Promise<SubscriptionRow | null> {
      const [row] = await db
        .select(columns)
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .where(
          and(
            eq(subscriptions.userId, userId),
            inArray(subscriptions.status, [...ACTIVE_SUBSCRIPTION_STATUSES]),
          ),
        )
        .orderBy(desc(subscriptions.createdAt))
        .limit(1);
      return row ?? null;
    },

    /**
     * Is this one of our plans?
     *
     * The webhook's guard against a metadata value it should not act
     * on. Cheap enough to ask every time, and the alternative - trusting
     * the id and letting the foreign key refuse the insert - turns a
     * clear "not our plan" into a constraint violation that reads like
     * a bug.
     */
    async planExists(planId: string): Promise<boolean> {
      const [row] = await db
        .select({ id: plans.id })
        .from(plans)
        .where(eq(plans.id, planId));
      return Boolean(row);
    },

    /**
     * Make the row match what Stripe just said.
     *
     * Returns the row as it now stands, so the caller can act on the
     * status without reading it back.
     */
    async upsertFromStripe(input: {
      stripeSubscriptionId: string;
      stripeCustomerId: string;
      userId: string | null;
      planId: string;
      status: SubscriptionStatus;
      currentPeriodEnd: Date | null;
      cancelAtPeriodEnd: boolean;
      endedAt?: Date | null;
    }): Promise<SubscriptionRow> {
      await db
        .insert(subscriptions)
        .values({
          stripeSubscriptionId: input.stripeSubscriptionId,
          stripeCustomerId: input.stripeCustomerId,
          userId: input.userId,
          planId: input.planId,
          status: input.status,
          currentPeriodEnd: input.currentPeriodEnd,
          cancelAtPeriodEnd: input.cancelAtPeriodEnd,
          endedAt: input.endedAt ?? null,
        })
        .onConflictDoUpdate({
          target: subscriptions.stripeSubscriptionId,
          set: {
            /*
             * userId is not overwritten with null. An event that does
             * not identify the person - and some do not - must not
             * erase the link we worked out when checkout completed.
             */
            userId: sql`coalesce(${subscriptions.userId}, excluded.user_id)`,
            planId: input.planId,
            status: input.status,
            currentPeriodEnd: input.currentPeriodEnd,
            cancelAtPeriodEnd: input.cancelAtPeriodEnd,
            endedAt: input.endedAt ?? null,
            updatedAt: new Date(),
          },
        });

      const row = await this.getByStripeId(input.stripeSubscriptionId);
      if (!row) {
        /* Unreachable: we just wrote it. Loud rather than a null check
           in every caller. */
        throw new Error(
          `subscription ${input.stripeSubscriptionId} vanished after upsert`,
        );
      }
      return row;
    },

    /**
     * Every published workbook a membership covers.
     *
     * Read fresh on each grant rather than stored, so a workbook
     * published today reaches today's members the next time anything
     * touches their subscription. It does NOT reach them before that,
     * which is the known gap: see the renewal sweep note in the
     * webhook service.
     */
    async listMemberProductIds(): Promise<string[]> {
      const rows = await db
        .select({ id: products.id })
        .from(products)
        .where(
          and(
            eq(products.membersIncluded, true),
            eq(products.status, 'published'),
            isNull(products.deletedAt),
          ),
        );
      return rows.map((row) => row.id);
    },
  };
}
