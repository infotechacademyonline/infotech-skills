import 'server-only';

/**
 * downloads.repository.ts
 * Writing and counting download events.
 * Called by: the downloads service, and 4.4's limit check.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { downloadEvents } from '@/db/schema';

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
    async countSince(input: {
      userId: string;
      productId: string;
      since: Date;
    }): Promise<number> {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(downloadEvents)
        .where(
          and(
            eq(downloadEvents.userId, input.userId),
            eq(downloadEvents.productId, input.productId),
            gte(downloadEvents.createdAt, input.since),
          ),
        );

      return row?.count ?? 0;
    },
  };
}
