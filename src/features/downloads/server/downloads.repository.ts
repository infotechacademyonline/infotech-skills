import 'server-only';

/**
 * downloads.repository.ts
 * Writing and counting download events.
 * Called by: the downloads service, and 4.4's limit check.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { downloadEvents } from '@/db/schema';

/**
 * Postgres' timestamptz text into a Date, or null if it will not parse.
 *
 * The format above is not ISO 8601 - a space where the T should be - and
 * is parsed here by a lenient runtime rather than a strict rule. Rather
 * than trust that forever, an unparseable value becomes null, which the
 * caller already handles: it falls back to telling the customer to come
 * back in an hour. A slightly generous wait is a far better failure than
 * a 500 on the one path that exists to handle abuse.
 */
function parsedAt(value: string | null): Date | null {
  if (value === null) {
    return null;
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function createDownloadsRepository(db: Db) {
  return {
    /** One row per fetch. Nothing to return: history has no id worth reading. */
    async record(input: {
      userId: string;
      productId: string;
      versionId: string;
    }): Promise<void> {
      await db.insert(downloadEvents).values({
        userId: input.userId,
        productId: input.productId,
        versionId: input.versionId,
      });
    },

    /**
     * How many times this person has fetched this workbook since a moment.
     *
     * Written now, used in 4.4. It exists here rather than there because
     * the index it relies on - (user_id, product_id, created_at) - was
     * designed for this query, and a query written months later against an
     * index nobody remembers the shape of is how a limit check turns into
     * a sequential scan over every download the store has ever served.
     */
    /**
     * How many times this person has downloaded this product.
     *
     * `since` is optional, and leaving it out means "ever". The per-purchase
     * limit needs exactly that: a cap of five downloads is not five per day
     * or five per month, it is five, full stop. Passing a sentinel date far
     * in the past would have worked, but it would also have put a
     * meaningless `created_at >= '1970-01-01'` into the query plan and left
     * the next reader wondering what 1970 meant.
     */
    async countSince(input: {
      userId: string;
      productId: string;
      since?: Date;
    }): Promise<number> {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(downloadEvents)
        .where(
          and(
            eq(downloadEvents.userId, input.userId),
            eq(downloadEvents.productId, input.productId),
            input.since
              ? gte(downloadEvents.createdAt, input.since)
              : undefined,
          ),
        );

      return row?.count ?? 0;
    },

    /**
     * How many times this person has downloaded ANYTHING since `since`, and
     * when the oldest of those was.
     *
     * Both facts in one query on purpose. The caller needs the timestamp
     * only to answer "come back in N minutes" when it refuses, and a second
     * round trip to learn that would be a round trip paid by every caller
     * to serve the rare one. `min()` over the same rows `count()` already
     * scanned is free.
     *
     * The index is on (user_id, product_id, created_at) and this query has
     * no product, so Postgres uses the user_id prefix and filters the rest.
     * That is fine while one person's events are few, which they are: the
     * limits in this very file are what keep them few.
     */
    async countForUserSince(input: { userId: string; since: Date }): Promise<{
      count: number;
      oldestAt: Date | null;
    }> {
      const [row] = await db
        .select({
          count: sql<number>`count(*)::int`,
          /*
           * Typed as the string it really is.
           *
           * Drizzle converts a timestamptz COLUMN to a Date on the way out,
           * but that mapper belongs to the column, and an aggregate is an
           * expression - so this arrives as the driver's raw text, e.g.
           * '2026-12-11 00:47:45.293174+00'. Writing `sql<Date>` here
           * typechecks and is simply false, and the caller then calls
           * .getTime() on a string. That bug would have surfaced only when
           * somebody actually hit the hourly limit, which is to say only
           * during the abuse this is meant to stop.
           */
          oldestAt: sql<string | null>`min(${downloadEvents.createdAt})`,
        })
        .from(downloadEvents)
        .where(
          and(
            eq(downloadEvents.userId, input.userId),
            gte(downloadEvents.createdAt, input.since),
          ),
        );

      return {
        count: row?.count ?? 0,
        oldestAt: parsedAt(row?.oldestAt ?? null),
      };
    },
  };
}
