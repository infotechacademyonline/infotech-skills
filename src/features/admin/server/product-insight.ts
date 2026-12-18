import 'server-only';

/**
 * product-insight.ts
 * The two side panels on a single workbook's page: how it has sold
 * lately, and what staff have done to it.
 *
 * Separate from products.ts on purpose. That module answers "what is
 * this workbook", which every catalogue screen needs; this one answers
 * "how is it doing", which only the detail page asks and which reaches
 * across into orders, reviews and the audit log to do it.
 */

import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { auditEvents, orderItems, orders, productReviews } from '@/db/schema';

/** The four figures under "Last 30 days". */
export interface ProductStats {
  sold: number;
  revenueCents: number;
  failedCheckouts: number;
  reviews: number;
}

export interface ProductChange {
  id: string;
  action: string;
  /**
   * The sentence written when the change was made.
   *
   * This is the field worth showing. Every catalogue change is logged
   * under the one action `product.updated`, so the action alone cannot
   * tell "Moved SQL Performance Workbook from published to draft" from
   * "Changed the title" - only the summary knows which happened.
   */
  summary: string;
  actorEmail: string | null;
  actorRole: string | null;
  createdAt: Date;
}

/** Thirty days back from now, as a Date the driver can bind. */
function thirtyDaysAgo(): Date {
  return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
}

/**
 * Sold, earned, lost and reviewed over the last thirty days.
 *
 * Counted per ORDER, not per line: an order holding this workbook
 * twice is one sale of it, and counting lines would report two. The
 * revenue figure is the opposite - it sums the line amounts, because
 * two copies really did bring in two copies' worth.
 */
export async function readProductStats(
  db: Db,
  productId: string,
): Promise<ProductStats> {
  const since = thirtyDaysAgo();

  const [row] = await db
    .select({
      sold: sql<number>`count(distinct ${orders.id}) filter (
        where ${orders.status} in ('paid','partially_refunded')
      )::int`,
      revenueCents: sql<number>`coalesce(sum(${orderItems.unitAmountCents}) filter (
        where ${orders.status} in ('paid','partially_refunded')
      ), 0)::int`,
      /*
       * Failed checkouts are a count of orders, not of attempts: the
       * same shopper retrying four times is one person who could not
       * buy, which is the thing worth looking into.
       */
      failedCheckouts: sql<number>`count(distinct ${orders.id}) filter (
        where ${orders.status} = 'failed'
      )::int`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(eq(orderItems.productId, productId), gte(orders.createdAt, since)),
    );

  const [reviewed] = await db
    .select({ reviews: sql<number>`count(*)::int` })
    .from(productReviews)
    .where(
      and(
        eq(productReviews.productId, productId),
        gte(productReviews.createdAt, since),
      ),
    );

  return {
    sold: row?.sold ?? 0,
    revenueCents: row?.revenueCents ?? 0,
    failedCheckouts: row?.failedCheckouts ?? 0,
    reviews: reviewed?.reviews ?? 0,
  };
}

/**
 * What staff have done to this workbook, newest first.
 *
 * Reads the actor's email off the audit row rather than joining users,
 * because that column is a copy taken when the entry was written. The
 * record has to outlive the account: "who changed the price" must stay
 * answerable after the person leaves.
 */
export async function readProductChanges(
  db: Db,
  productId: string,
  limit = 5,
): Promise<ProductChange[]> {
  return db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      summary: auditEvents.summary,
      actorEmail: auditEvents.actorEmail,
      actorRole: auditEvents.actorRole,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.subjectType, 'product'),
        eq(auditEvents.subjectId, productId),
      ),
    )
    .orderBy(desc(auditEvents.createdAt))
    .limit(limit);
}
