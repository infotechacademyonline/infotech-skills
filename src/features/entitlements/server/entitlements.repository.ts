/**
 * entitlements.repository.ts
 * Every SQL statement that touches the entitlements table.
 * Called by: entitlements.service.ts, and nothing else.
 *
 * The split is the same one the catalog feature uses: this file knows about
 * Drizzle and columns, the service knows about rules, and the application
 * only ever sees the service. Keeping SQL in one file is what makes the
 * single most important query in this codebase - "is this person entitled?" -
 * something you can read in full in one place.
 */
import 'server-only';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { entitlements, products } from '@/db/schema';
import type { EntitlementAccess } from '../access';

export interface EntitlementRow {
  id: string;
  productId: string;
  productSlug: string;
  productTitle: string;
  includesAnswerSheet?: boolean;
  access: string;
  source: string;
  endsAt: Date | null;
  createdAt: Date;
}

export function createEntitlementsRepository(db: Db) {
  /**
   * What makes a grant LIVE, expressed once.
   *
   * Two conditions, and both are easy to forget separately:
   *
   *   revoked_at is null                  nobody took it back
   *   ends_at is null or ends_at > now()  it has not run out
   *
   * `now()` is evaluated by Postgres, not by Node. That is deliberate: the
   * application server's clock and the database's clock are two different
   * clocks, and a paywall that disagrees with itself by a few seconds either
   * way is a bug you cannot reproduce. The database holds the data, so the
   * database decides what time it is.
   *
   * This predicate is the one thing in this file that must never be
   * copy-pasted. A query that checks revocation but forgets expiry gives a
   * lapsed member permanent access, and it does so silently.
   */
  const isLive = () =>
    and(
      isNull(entitlements.revokedAt),
      or(isNull(entitlements.endsAt), sql`${entitlements.endsAt} > now()`),
    );

  return {
    /**
     * Every LIVE access level this user holds for one product.
     *
     * Returns levels rather than a yes/no because the caller is comparing
     * against a requirement, and because a user can legitimately hold both
     * at once - bought the workbook AND subscribed. Deciding "is download
     * enough for read_online" is ranking logic, which belongs in the
     * service, not in SQL.
     */
    async accessLevelsFor(
      userId: string,
      productId: string,
    ): Promise<string[]> {
      const rows = await db
        .select({ access: entitlements.access })
        .from(entitlements)
        .where(
          and(
            eq(entitlements.userId, userId),
            eq(entitlements.productId, productId),
            isLive(),
          ),
        );

      return rows.map((r) => r.access);
    },

    /**
     * The user's library: one row per live grant, with the product named.
     *
     * Joined to products so a library page does not have to fetch each
     * workbook separately - the N+1 query problem, which is invisible with
     * three rows and ruinous with three hundred.
     *
     * Soft-deleted products are still included on purpose. If a workbook is
     * withdrawn from sale, the people who already bought it keep it; hiding
     * it from their library would look exactly like losing it.
     */
    async listForUser(userId: string): Promise<EntitlementRow[]> {
      return db
        .select({
          id: entitlements.id,
          productId: entitlements.productId,
          productSlug: products.slug,
          productTitle: products.title,
          includesAnswerSheet: products.includesAnswerSheet,
          access: entitlements.access,
          source: entitlements.source,
          endsAt: entitlements.endsAt,
          createdAt: entitlements.createdAt,
        })
        .from(entitlements)
        .innerJoin(products, eq(products.id, entitlements.productId))
        .where(and(eq(entitlements.userId, userId), isLive()))
        .orderBy(desc(entitlements.createdAt));
    },

    /**
     * Create a grant, or extend the one that is already there.
     *
     * An upsert, keyed on the partial unique index, and it has to be: Stripe
     * promises webhooks at-least-once, not exactly-once, so the same
     * purchase can arrive twice. A plain INSERT would fail the second time
     * and a retry loop would keep failing; an upsert makes delivery number
     * two a no-op that still ends in the right state. That is what
     * idempotency means in practice.
     *
     * `target` names the three columns of entitlements_one_live_idx and
     * repeats its WHERE, because Postgres needs to be told which partial
     * index the conflict is against.
     *
     * On conflict it moves ends_at. That is renewal: a membership month
     * rolling over should push the deadline out, not create a second row.
     */
    async grant(input: {
      userId: string;
      productId: string;
      access: EntitlementAccess;
      source: 'purchase' | 'membership' | 'manual';
      /*
       * Required in practice for `source: 'purchase'`, and the database
       * says so (`entitlements_purchase_has_order`). Typed optional rather
       * than split into two overloads because membership and manual grants
       * genuinely have no order, and a union here would make every caller
       * narrow a type to express something the check constraint already
       * states once, in the place that cannot be bypassed.
       */
      orderId?: string | null;
      endsAt?: Date | null;
    }): Promise<{ id: string }> {
      const [row] = await db
        .insert(entitlements)
        .values({
          userId: input.userId,
          productId: input.productId,
          access: input.access,
          source: input.source,
          orderId: input.orderId ?? null,
          endsAt: input.endsAt ?? null,
        })
        .onConflictDoUpdate({
          target: [
            entitlements.userId,
            entitlements.productId,
            entitlements.access,
          ],
          targetWhere: isNull(entitlements.revokedAt),
          /*
           * The live grant now points at the order that MOST RECENTLY
           * justified it. Someone who buys the same workbook twice has one
           * live grant, and refunding the latest order revokes it - which
           * is the right default, since that is the payment being undone.
           * An earlier order that also paid for the same thing is a
           * support case, and a rare one; the alternative, keeping the
           * first order forever, makes the common refund silently fail
           * instead.
           */
          set: { endsAt: input.endsAt ?? null, orderId: input.orderId ?? null },
        })
        .returning({ id: entitlements.id });

      if (!row) {
        /*
         * Unreachable with the upsert above, which either inserts or
         * updates and returns either way. Thrown rather than returned as
         * null so a future edit that breaks the invariant - swapping to
         * onConflictDoNothing, say, which returns no rows - fails here
         * instead of handing a caller `undefined` it will dereference.
         */
        throw new Error('grant() returned no row');
      }

      return row;
    },

    /**
     * Take access back. Returns how many grants were affected.
     *
     * An UPDATE, never a DELETE - see the note on revoked_at in the schema.
     * Scoped to live rows so revoking twice does not rewrite the first
     * revocation's timestamp, which is the one a chargeback would be argued
     * from.
     *
     * `access` is optional because the two callers want different things: a
     * refund revokes the one level that was bought, while a cancelled
     * membership or a fraud block takes everything for that product.
     *
     * `source` is optional for a sharper reason. A membership ending
     * must take back only what the membership gave: somebody who
     * subscribed AND bought a workbook keeps the workbook. Without
     * this filter, cancelling a membership would quietly confiscate
     * a purchase - which the source column exists to prevent, and
     * which no test would catch unless one person had both.
     */
    async revoke(
      userId: string,
      productId: string,
      access?: EntitlementAccess,
      source?: 'purchase' | 'membership' | 'manual',
    ): Promise<number> {
      const rows = await db
        .update(entitlements)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(entitlements.userId, userId),
            eq(entitlements.productId, productId),
            isNull(entitlements.revokedAt),
            ...(access ? [eq(entitlements.access, access)] : []),
            ...(source ? [eq(entitlements.source, source)] : []),
          ),
        )
        .returning({ id: entitlements.id });

      return rows.length;
    },
  };
}
