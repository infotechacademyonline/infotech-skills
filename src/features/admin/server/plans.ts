/**
 * plans.ts
 * Membership plans and what they cost.
 * Called by: the Settings screen, and the storefront pricing page.
 *
 * Prices are append-only here exactly as they are for workbooks: a
 * change deactivates the old row and inserts a new one. A subscription
 * taken out in March has to stay explicable at the price it was
 * actually sold for, and an UPDATE would erase that.
 */
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { plans, prices } from '@/db/schema';

export interface PlanSummary {
  id: string;
  slug: string;
  name: string;
  interval: 'month' | 'year';
  tagline: string | null;
  isActive: boolean;
  /** Null when nobody has set a price yet. */
  amountCents: number | null;
  currency: string;
}

/** What the storefront shows: "$15" / "$120". */
export function formatAmount(amountCents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    /*
     * Whole pounds and dollars when the price is whole, which plan
     * prices almost always are. "$15" reads as a price; "$15.00" reads
     * as an invoice.
     */
    minimumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
  }).format(amountCents / 100);
}

export function createPlansRepository(db: Db) {
  return {
    /**
     * Every plan, active or not, with its live price.
     *
     * Staff need the withdrawn ones too - that is how a plan comes
     * back - so this does not filter, and the screen shows the state.
     */
    async list(): Promise<PlanSummary[]> {
      const rows = await db
        .select({
          id: plans.id,
          slug: plans.slug,
          name: plans.name,
          interval: plans.interval,
          tagline: plans.tagline,
          isActive: plans.isActive,
          amountCents: prices.amountCents,
          currency: prices.currency,
        })
        .from(plans)
        .leftJoin(
          prices,
          and(eq(prices.planId, plans.id), eq(prices.active, true)),
        )
        .orderBy(asc(plans.sortOrder));

      return rows.map((row) => ({
        ...row,
        /* The check constraint guarantees these two; the types do not. */
        interval: row.interval as 'month' | 'year',
        currency: row.currency ?? 'USD',
      }));
    },

    /** What the pricing page shows. */
    async listActive(): Promise<PlanSummary[]> {
      return (await this.list()).filter((plan) => plan.isActive);
    },

    /**
     * Set a plan's price.
     *
     * Two statements in one transaction: retire whatever was active,
     * then insert the new row. Not one UPDATE, for the reason at the
     * top of this file - and not two separate calls, because between
     * them a reader would see either no active price or two, and
     * `prices_one_active_plan_idx` would refuse the second anyway.
     */
    async setPrice(input: {
      planId: string;
      amountCents: number;
      currency?: string;
      interval: 'month' | 'year';
    }): Promise<void> {
      await db.transaction(async (tx) => {
        await tx
          .update(prices)
          .set({ active: false, updatedAt: new Date() })
          .where(and(eq(prices.planId, input.planId), eq(prices.active, true)));

        await tx.insert(prices).values({
          planId: input.planId,
          /* Explicitly null: the constraint wants exactly one owner. */
          productId: null,
          amountCents: input.amountCents,
          currency: input.currency ?? 'USD',
          interval: input.interval,
          active: true,
        });
      });
    },

    /**
     * Put a plan on sale, or take it off.
     *
     * Taking it off never touches the price or anybody's subscription.
     * It means "stop offering this", not "this never existed".
     */
    async setActive(planId: string, isActive: boolean): Promise<void> {
      await db
        .update(plans)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(plans.id, planId));
    },

    /** For a guard: is this id a plan at all? */
    async exists(planId: string): Promise<boolean> {
      const [row] = await db
        .select({ id: plans.id })
        .from(plans)
        .where(eq(plans.id, planId));
      return Boolean(row);
    },

    /**
     * Plans that are on sale but have no price.
     *
     * Worth knowing about: such a plan renders as "—" on the pricing
     * page, which looks like a bug to a visitor and like nothing at all
     * to staff. The Settings screen uses this to say so out loud.
     */
    async listUnpriced(): Promise<string[]> {
      const rows = await db
        .select({ slug: plans.slug })
        .from(plans)
        .leftJoin(
          prices,
          and(eq(prices.planId, plans.id), eq(prices.active, true)),
        )
        .where(and(eq(plans.isActive, true), isNull(prices.id)));
      return rows.map((row) => row.slug);
    },
  };
}
