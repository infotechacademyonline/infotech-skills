import 'server-only';

/**
 * admin/server/dashboard.ts
 * The queries the staff dashboard needs that stats.ts does not answer.
 * Called by: (admin)/admin/page.tsx.
 *
 * stats.ts answers "how much, compared with before". The dashboard design
 * also asks four questions it cannot: who bought what just now, what has
 * the team been doing, how the catalogue divides up, and who has just
 * signed up. Those are lists and groupings rather than aggregates, so
 * they live here instead of growing stats.ts a second personality.
 *
 * Everything is read-only, and everything is real. Where the design shows
 * a figure this shop cannot produce, the page says so rather than
 * printing a plausible number.
 */
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  auditEvents,
  orderItems,
  orders,
  prices,
  productReviews,
  products,
  productTracks,
  productVersions,
  tracks,
  users,
} from '@/db/schema';

/** Money actually taken. Mirrors stats.ts and orders/server/series.ts. */
const EARNING_STATUSES = ['paid', 'partially_refunded'] as const;

/* ------------------------------------------------------------------ */
/* recent orders                                                        */
/* ------------------------------------------------------------------ */

export interface RecentOrder {
  id: string;
  /** The ISK-10486 number, unformatted. */
  number: number;
  customerName: string | null;
  email: string;
  /** The single product, or null when the order holds several. */
  productTitle: string | null;
  itemCount: number;
  status: string;
  totalCents: number;
  currency: string;
  createdAt: Date;
}

/**
 * The newest orders, with enough about each to show a row.
 *
 * One query with a lateral join rather than a list of orders followed by
 * a second query for their items. The N+1 version is the obvious one and
 * it puts six round trips behind a dashboard that is already waiting on
 * five other queries.
 */
export async function readRecentOrders(
  db: Db,
  limit = 5,
): Promise<RecentOrder[]> {
  const rows = await db
    .select({
      id: orders.id,
      number: orders.orderNumber,
      customerName: users.name,
      email: orders.email,
      status: orders.status,
      totalCents: orders.totalCents,
      currency: orders.currency,
      createdAt: orders.createdAt,
      /*
       * The title only when the order holds exactly one product. With two
       * or more there is no honest single title, and picking the first
       * would quietly hide the rest.
       */
      productTitle: sql<string | null>`(
        select case when count(*) = 1 then min(p.title) else null end
        from ${orderItems} oi join ${products} p on p.id = oi.product_id
        where oi.order_id = ${orders.id}
      )`,
      itemCount: sql<number>`(
        select count(*)::int from ${orderItems} oi where oi.order_id = ${orders.id}
      )`,
    })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .orderBy(desc(orders.createdAt))
    .limit(Math.max(1, Math.min(50, limit)));

  return rows;
}

/* ------------------------------------------------------------------ */
/* activity                                                            */
/* ------------------------------------------------------------------ */

export interface ActivityEntry {
  id: string;
  actorEmail: string;
  actorName: string | null;
  action: string;
  summary: string;
  createdAt: Date;
}

/**
 * The last few audit entries, for the Activity panel.
 *
 * Reads the audit log rather than reconstructing a feed from the orders
 * and products tables. The audit log is the record of what happened; a
 * feed assembled from current state can only show what is true now, and
 * would silently lose anything since undone.
 */
export async function readActivity(
  db: Db,
  limit = 4,
): Promise<ActivityEntry[]> {
  return db
    .select({
      id: auditEvents.id,
      actorEmail: auditEvents.actorEmail,
      actorName: users.name,
      action: auditEvents.action,
      summary: auditEvents.summary,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorId))
    .orderBy(desc(auditEvents.createdAt))
    .limit(Math.max(1, Math.min(50, limit)));
}

/* ------------------------------------------------------------------ */
/* catalogue mix                                                       */
/* ------------------------------------------------------------------ */

export interface TrackSlice {
  slug: string;
  name: string;
  count: number;
}

export interface CatalogueMix {
  total: number;
  tracks: TrackSlice[];
  paid: number;
  free: number;
  /** Published products that have a current file behind them. */
  withFile: number;
  /** The free product's title, when there is exactly one. */
  freeTitle: string | null;
}

/**
 * How the published catalogue divides up.
 *
 * A product can sit in more than one track - the schema allows it on
 * purpose, because "Python Automation Builder" is plausibly both
 * Programming and Data - so these counts can add up to more than the
 * total. The design's bar is drawn in proportion to the counts rather
 * than as shares of the whole for exactly that reason, and the total is
 * printed separately so the two are never confused.
 */
export async function readCatalogueMix(db: Db): Promise<CatalogueMix> {
  const published = and(
    eq(products.status, 'published'),
    sql`${products.deletedAt} is null`,
  );

  const [trackRows, totalRows, priceRows, fileRows, freeRows] =
    await Promise.all([
      db
        .select({
          slug: tracks.slug,
          name: tracks.name,
          count: sql<number>`count(${products.id})::int`,
        })
        .from(tracks)
        .leftJoin(productTracks, eq(productTracks.trackId, tracks.id))
        .leftJoin(
          products,
          and(eq(products.id, productTracks.productId), published),
        )
        .groupBy(tracks.slug, tracks.name, tracks.sortOrder)
        .orderBy(tracks.sortOrder),

      db
        .select({ n: sql<number>`count(*)::int` })
        .from(products)
        .where(published),

      /*
       * Free means every active price is zero. A product with no price at
       * all is not free, it is unfinished, so it counts as neither.
       */
      db
        .select({
          free: sql<number>`count(*) filter (where coalesce(mn.amount, -1) = 0)::int`,
          paid: sql<number>`count(*) filter (where coalesce(mn.amount, -1) > 0)::int`,
        })
        .from(products)
        .leftJoin(
          sql`(select product_id, min(amount_cents) amount
               from ${prices} where active group by product_id) mn`,
          sql`mn.product_id = ${products.id}`,
        )
        .where(published),

      db
        .select({ n: sql<number>`count(*)::int` })
        .from(products)
        .where(
          and(
            published,
            sql`exists (
              select 1 from ${productVersions}
              where ${productVersions.productId} = ${products.id}
                and ${productVersions.isCurrent}
            )`,
          ),
        ),

      db
        .select({ title: products.title })
        .from(products)
        .leftJoin(
          sql`(select product_id, min(amount_cents) amount
               from ${prices} where active group by product_id) mn2`,
          sql`mn2.product_id = ${products.id}`,
        )
        .where(and(published, sql`mn2.amount = 0`))
        .limit(2),
    ]);

  return {
    total: totalRows[0]?.n ?? 0,
    tracks: trackRows.filter((row) => row.count > 0),
    paid: priceRows[0]?.paid ?? 0,
    free: priceRows[0]?.free ?? 0,
    withFile: fileRows[0]?.n ?? 0,
    freeTitle: freeRows.length === 1 ? (freeRows[0]?.title ?? null) : null,
  };
}

/* ------------------------------------------------------------------ */
/* new customers                                                       */
/* ------------------------------------------------------------------ */

export interface NewCustomers {
  count: number;
  /** A few of them, for the stack of initials. */
  faces: { name: string | null; email: string }[];
}

export async function readNewCustomers(
  db: Db,
  since: Date,
  faces = 3,
): Promise<NewCustomers> {
  const [countRows, faceRows] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(and(eq(users.role, 'customer'), gte(users.createdAt, since))),

    db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(and(eq(users.role, 'customer'), gte(users.createdAt, since)))
      .orderBy(desc(users.createdAt))
      .limit(Math.max(0, Math.min(10, faces))),
  ]);

  return { count: countRows[0]?.n ?? 0, faces: faceRows };
}

/* ------------------------------------------------------------------ */
/* the counts on the nav                                               */
/* ------------------------------------------------------------------ */

export interface NavCounts {
  productsNeedingFile: number;
  ordersNeedingLook: number;
  reviewsWaiting: number;
}

/**
 * The little badges beside the nav links.
 *
 * A badge is a promise that something is waiting, so each of these counts
 * something a person can actually act on: a product on sale with no file,
 * an order that failed, a review nobody has approved. A count of all
 * orders would sit there forever and teach everyone to ignore it.
 */
export async function readNavCounts(db: Db): Promise<NavCounts> {
  const [fileRows, orderRows, reviewRows] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(products)
      .where(
        and(
          eq(products.status, 'published'),
          sql`${products.deletedAt} is null`,
          sql`not exists (
            select 1 from ${productVersions}
            where ${productVersions.productId} = ${products.id}
              and ${productVersions.isCurrent}
          )`,
        ),
      ),

    db
      .select({ n: sql<number>`count(*)::int` })
      .from(orders)
      .where(inArray(orders.status, ['failed'])),

    db
      .select({ n: sql<number>`count(*)::int` })
      .from(productReviews)
      .where(eq(productReviews.status, 'pending')),
  ]);

  return {
    productsNeedingFile: fileRows[0]?.n ?? 0,
    ordersNeedingLook: orderRows[0]?.n ?? 0,
    reviewsWaiting: reviewRows[0]?.n ?? 0,
  };
}

/* ------------------------------------------------------------------ */
/* the headline pills                                                  */
/* ------------------------------------------------------------------ */

export interface WindowCounts {
  paidOrders: number;
  failedOrders: number;
}

/** The two pills on the revenue card: "1 paid order", "2 failed". */
export async function readWindowCounts(
  db: Db,
  since: Date,
): Promise<WindowCounts> {
  const rows = await db
    .select({
      paid: sql<number>`count(*) filter (where ${orders.status} in ('paid','partially_refunded'))::int`,
      failed: sql<number>`count(*) filter (where ${orders.status} = 'failed')::int`,
    })
    .from(orders)
    .where(gte(orders.createdAt, since));

  return {
    paidOrders: rows[0]?.paid ?? 0,
    failedOrders: rows[0]?.failed ?? 0,
  };
}

export { EARNING_STATUSES };
