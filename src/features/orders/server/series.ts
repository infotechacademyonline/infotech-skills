/**
 * series.ts
 * Daily figures over a window, for the dashboard's charts.
 * Called by: the staff dashboard, and the customer dashboard for one
 * person's own spending.
 *
 * Why this is not part of stats.ts
 * --------------------------------
 * stats.ts answers "how much, right now, compared with before". This
 * answers "what did the shape look like". They are read together but
 * they are different questions, and the SQL has nothing in common: one
 * is aggregates over two windows, this is one row per day.
 *
 * THE GAP-FILLING IS THE WHOLE POINT. A plain `group by date` returns
 * only the days that had an order. Plot those points evenly spaced and a
 * quiet fortnight disappears - two sales three weeks apart become
 * adjacent peaks, and the line describes a business that does not exist.
 * generate_series produces every day in the window and the orders are
 * joined onto it, so a day with nothing is a zero rather than a missing
 * point. It is the difference between a chart and a decoration.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { orders } from '@/db/schema';

/**
 * Statuses that represent money actually taken.
 *
 * The same list stats.ts uses, and for the same reason: a refunded order
 * earned nothing, while a partially refunded one earned the part that
 * was kept. Duplicated as a constant rather than imported so that the
 * two files cannot silently diverge without a test noticing - see the
 * test that asserts they agree.
 */
export const EARNING_STATUSES = ['paid', 'partially_refunded'] as const;

export interface DayPoint {
  /** YYYY-MM-DD, in UTC. */
  day: string;
  cents: number;
  orders: number;
}

/**
 * One row per day for the last `days` days, oldest first, including today
 * and including days with nothing at all.
 *
 * UTC throughout. A "day" has to mean one thing, and the alternative -
 * the server's local zone - means the boundary moves when the container
 * moves, and yesterday's total changes after a deploy.
 */
export async function readRevenueSeries(
  db: Db,
  now: Date = new Date(),
  days = 30,
): Promise<DayPoint[]> {
  /*
   * Clamped. `days` reaches this from a caller, and generate_series will
   * cheerfully build a million rows if asked - a slow page is the polite
   * version of what that does to the database.
   */
  const span = Math.max(1, Math.min(365, Math.trunc(days)));
  const end = now.toISOString();

  const rows = await db
    .select({
      day: sql<string>`to_char(d.day, 'YYYY-MM-DD')`,
      cents: sql<number>`coalesce(sum(${orders.totalCents}), 0)::int`,
      orders: sql<number>`count(${orders.id})::int`,
    })
    .from(
      sql`generate_series(
            (${end}::timestamptz at time zone 'UTC')::date - ${span - 1}::int,
            (${end}::timestamptz at time zone 'UTC')::date,
            interval '1 day'
          ) as d(day)`,
    )
    /*
     * A LEFT join, and the status filter lives in the join condition
     * rather than a WHERE. In a WHERE it would discard the generated day
     * itself whenever that day had no qualifying order - reintroducing
     * exactly the gaps this function exists to remove.
     */
    .leftJoin(
      orders,
      and(
        sql`(${orders.createdAt} at time zone 'UTC')::date = d.day`,
        inArray(orders.status, [...EARNING_STATUSES]),
      ),
    )
    .groupBy(sql`d.day`)
    .orderBy(sql`d.day`);

  return rows;
}

/**
 * One person's own spending, same shape.
 *
 * Separate from the function above rather than a parameter on it: a
 * missing user id would turn a personal chart into the whole shop's
 * takings, shown to a customer. A different function cannot be called by
 * accident with an argument left out.
 */
export async function readUserSpendSeries(
  db: Db,
  userId: string,
  now: Date = new Date(),
  days = 30,
): Promise<DayPoint[]> {
  const span = Math.max(1, Math.min(365, Math.trunc(days)));
  const end = now.toISOString();

  return db
    .select({
      day: sql<string>`to_char(d.day, 'YYYY-MM-DD')`,
      cents: sql<number>`coalesce(sum(${orders.totalCents}), 0)::int`,
      orders: sql<number>`count(${orders.id})::int`,
    })
    .from(
      sql`generate_series(
            (${end}::timestamptz at time zone 'UTC')::date - ${span - 1}::int,
            (${end}::timestamptz at time zone 'UTC')::date,
            interval '1 day'
          ) as d(day)`,
    )
    .leftJoin(
      orders,
      and(
        sql`(${orders.createdAt} at time zone 'UTC')::date = d.day`,
        inArray(orders.status, [...EARNING_STATUSES]),
        eq(orders.userId, userId),
      ),
    )
    .groupBy(sql`d.day`)
    .orderBy(sql`d.day`);
}
