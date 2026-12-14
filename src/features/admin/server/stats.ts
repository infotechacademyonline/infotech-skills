/**
 * admin/server/stats.ts
 * The numbers on the staff dashboard, read in one pass.
 *
 * Every figure here is a ROLLING 30 days against the 30 before it, never a
 * calendar month. On the 2nd of the month a calendar comparison shows two
 * days of trading against thirty-one and reports the business collapsing;
 * people learn to ignore the page for the first week, which is the week
 * they most need it. Rolling windows always compare like with like.
 *
 * `now` is an argument rather than a call to Date.now() inside, so a test
 * can place an order "yesterday" and "forty days ago" and get a stable
 * answer. A function that reads the clock itself can only be tested by
 * waiting.
 *
 * On money: revenue counts orders that reached 'paid' or
 * 'partially_refunded', and it is GROSS. We do not store how much of a
 * partial refund was returned - only that one happened - so a net figure
 * would be a guess dressed as an accounting number. The page says "before
 * refunds" and shows the refund count beside it rather than quietly
 * reporting a total that no bank statement will ever match.
 */
import { and, count, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  orderItems,
  orders,
  products,
  productVersions,
  users,
} from '@/db/schema';

const WINDOW_DAYS = 30;

/** How long a 'pending' order has to sit before it is clearly abandoned. */
const STALE_PENDING_HOURS = 24;

/** Statuses that represent money actually taken. */
const EARNING_STATUSES = ['paid', 'partially_refunded'] as const;

export interface TopProduct {
  slug: string;
  title: string;
  units: number;
  revenueCents: number;
}

export interface AdminStats {
  currency: string;
  revenue: { current: number; previous: number };
  paidOrders: { current: number; previous: number };
  newCustomers: { current: number; previous: number };
  catalogue: { published: number; draft: number };
  attention: {
    stalePending: number;
    failedPayments: number;
    refunds: number;
    publishedWithoutFile: number;
  };
  topProducts: TopProduct[];
  staff: { email: string; name: string | null; role: string }[];
}

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export async function readAdminStats(
  db: Db,
  now: Date = new Date(),
): Promise<AdminStats> {
  const windowStart = daysAgo(now, WINDOW_DAYS);
  const previousStart = daysAgo(now, WINDOW_DAYS * 2);

  /*
   * ISO strings, not Date objects, inside the raw sql`` templates below.
   *
   * Drizzle serialises a Date correctly in its own helpers - gte(), lt()
   * and friends - but a Date interpolated into a raw template reaches
   * postgres.js as a bare parameter it refuses to encode:
   * "The string argument must be of type string ... Received an instance
   * of Date". It typechecks perfectly and fails on the first call.
   *
   * The explicit ::timestamptz cast is what keeps the comparison a
   * timestamp comparison rather than string-against-timestamp.
   */
  const windowStartSql = windowStart.toISOString();
  const staleBefore = new Date(
    now.getTime() - STALE_PENDING_HOURS * 60 * 60 * 1000,
  );

  /*
   * One round trip per question, all fired together. These do not depend
   * on each other, so awaiting them in sequence would just add up the
   * latencies for no reason.
   */
  const [
    revenueRows,
    customerRows,
    catalogueRows,
    stalePendingRows,
    failedRows,
    refundRows,
    withoutFileRows,
    topProductRows,
    staffRows,
  ] = await Promise.all([
    /*
     * Both windows in ONE query via FILTER, not two.
     *
     * Two queries would be two instants: an order paid between them lands
     * in neither window or in both, and the dashboard shows arithmetic
     * that does not add up. One statement sees one snapshot.
     */
    db
      .select({
        currentCents: sql<number>`coalesce(sum(${orders.totalCents}) filter (where ${orders.createdAt} >= ${windowStartSql}::timestamptz), 0)::int`,
        previousCents: sql<number>`coalesce(sum(${orders.totalCents}) filter (where ${orders.createdAt} < ${windowStartSql}::timestamptz), 0)::int`,
        currentOrders: sql<number>`count(*) filter (where ${orders.createdAt} >= ${windowStartSql}::timestamptz)::int`,
        previousOrders: sql<number>`count(*) filter (where ${orders.createdAt} < ${windowStartSql}::timestamptz)::int`,
        currency: sql<string>`coalesce(max(${orders.currency}), 'USD')`,
      })
      .from(orders)
      .where(
        and(
          inArray(orders.status, [...EARNING_STATUSES]),
          gte(orders.createdAt, previousStart),
        ),
      ),

    db
      .select({
        current: sql<number>`count(*) filter (where ${users.createdAt} >= ${windowStartSql}::timestamptz)::int`,
        previous: sql<number>`count(*) filter (where ${users.createdAt} < ${windowStartSql}::timestamptz)::int`,
      })
      .from(users)
      .where(gte(users.createdAt, previousStart)),

    db
      .select({ status: products.status, n: count() })
      .from(products)
      .groupBy(products.status),

    db
      .select({ n: count() })
      .from(orders)
      .where(
        and(eq(orders.status, 'pending'), lt(orders.createdAt, staleBefore)),
      ),

    db
      .select({ n: count() })
      .from(orders)
      .where(
        and(eq(orders.status, 'failed'), gte(orders.createdAt, windowStart)),
      ),

    db
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          inArray(orders.status, ['refunded', 'partially_refunded']),
          gte(orders.createdAt, windowStart),
        ),
      ),

    /*
     * Published, on sale, and with nothing a buyer could actually receive.
     * The worst state in the shop: they pay, get nothing, and the first
     * anybody hears of it is an email.
     *
     * The test is "no CURRENT version", not "no version row". A download
     * is served from the version flagged isCurrent (see
     * catalog.repository.ts), so a product carrying three old versions and
     * no current one is exactly as undeliverable as one carrying none at
     * all - and far easier to miss, because the product page looks
     * populated. An earlier version of this query asked only whether any
     * row existed, and quietly reported that case as healthy.
     *
     * This also matches what the publish guard in admin/actions.ts
     * enforces, so the dashboard counts the same thing the panel refuses
     * to let you create. Two different definitions of "broken" in one
     * system is how a number stops being believed.
     */
    db
      .select({ n: count() })
      .from(products)
      .where(
        and(
          eq(products.status, 'published'),
          sql`not exists (
            select 1 from ${productVersions}
            where ${productVersions.productId} = ${products.id}
              and ${productVersions.isCurrent}
          )`,
        ),
      ),

    db
      .select({
        slug: products.slug,
        title: products.title,
        units: sql<number>`sum(${orderItems.quantity})::int`,
        revenueCents: sql<number>`sum(${orderItems.unitAmountCents} * ${orderItems.quantity})::int`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(
        and(
          inArray(orders.status, [...EARNING_STATUSES]),
          gte(orders.createdAt, windowStart),
        ),
      )
      .groupBy(products.slug, products.title)
      .orderBy(
        desc(sql`sum(${orderItems.unitAmountCents} * ${orderItems.quantity})`),
      )
      .limit(5),

    /*
     * Everyone who can open this panel. Not a vanity list: a shop where
     * nobody can name who holds the keys is a shop that never notices a
     * leaver keeping them.
     */
    db
      .select({ email: users.email, name: users.name, role: users.role })
      .from(users)
      .where(inArray(users.role, ['support', 'editor', 'admin', 'owner']))
      .orderBy(users.email),
  ]);

  const revenue = revenueRows[0];
  const customers = customerRows[0];

  const byStatus = new Map(catalogueRows.map((r) => [r.status, r.n]));

  return {
    currency: revenue?.currency ?? 'USD',
    revenue: {
      current: revenue?.currentCents ?? 0,
      previous: revenue?.previousCents ?? 0,
    },
    paidOrders: {
      current: revenue?.currentOrders ?? 0,
      previous: revenue?.previousOrders ?? 0,
    },
    newCustomers: {
      current: customers?.current ?? 0,
      previous: customers?.previous ?? 0,
    },
    catalogue: {
      published: byStatus.get('published') ?? 0,
      draft: byStatus.get('draft') ?? 0,
    },
    attention: {
      stalePending: stalePendingRows[0]?.n ?? 0,
      failedPayments: failedRows[0]?.n ?? 0,
      refunds: refundRows[0]?.n ?? 0,
      publishedWithoutFile: withoutFileRows[0]?.n ?? 0,
    },
    topProducts: topProductRows.map((r) => ({
      slug: r.slug,
      title: r.title,
      units: r.units ?? 0,
      revenueCents: r.revenueCents ?? 0,
    })),
    staff: staffRows,
  };
}
