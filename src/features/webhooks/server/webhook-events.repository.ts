import 'server-only';

/**
 * webhook-events.repository.ts
 * The record of which Stripe events we have already dealt with.
 * Called by: the webhook service.
 *
 * What this table is, and what it is NOT
 * --------------------------------------
 * It is an audit trail and a short-circuit. It is NOT the thing that makes
 * processing safe to repeat, and reading it as though it were is how a
 * payment system develops a hole.
 *
 * The reasoning: Stripe guarantees AT-LEAST-ONCE delivery, never
 * exactly-once, so the same event will sometimes arrive twice - two
 * containers, two deliveries, genuinely at once. A naive "have I seen this
 * id?" check looks like it solves that, but it only narrows the window:
 * between the read and the write, both containers can answer "no".
 *
 * So the real guarantees live in the database, and they are the ones 3.1
 * built: the order moves `pending -> paid` by compare-and-set, so exactly
 * one caller can win, and entitlements are granted by an upsert against a
 * partial unique index, so granting twice produces one row. This table
 * saves work and gives support something to read. It is defence in depth,
 * and it is the shallowest layer.
 *
 * Which is also why `markProcessed` is a separate call from `claim`. A
 * crash between them leaves a row with `processed_at` still null, and the
 * partial index `webhook_events_unprocessed_idx` exists so those are
 * findable. The service treats that case by doing the work again rather
 * than trusting its own bookkeeping - see the note on self-healing there.
 */
import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { webhookEvents } from '@/db/schema';

export interface WebhookEventRow {
  id: string;
  type: string;
  processedAt: Date | null;
  error: string | null;
  createdAt: Date;
}

export function createWebhookEventsRepository(db: Db) {
  return {
    /**
     * Write down that this event arrived, if it is new.
     *
     * Returns true when this call inserted the row, false when the id was
     * already there. `onConflictDoNothing` is one statement, so the check
     * and the write cannot be separated by another container - which is
     * precisely the gap a `select` followed by an `insert` leaves open.
     */
    async claim(id: string, type: string): Promise<boolean> {
      const inserted = await db
        .insert(webhookEvents)
        .values({ id, type })
        .onConflictDoNothing({ target: webhookEvents.id })
        .returning({ id: webhookEvents.id });

      return inserted.length === 1;
    },

    /** Mark an event finished. `now()` in SQL, not a Date from this process. */
    async markProcessed(id: string): Promise<void> {
      await db
        .update(webhookEvents)
        .set({ processedAt: sql`now()`, error: null })
        .where(eq(webhookEvents.id, id));
    },

    /**
     * Record that handling an event failed, leaving `processed_at` null.
     *
     * Null is the point: the row stays in the unprocessed index, so a
     * sweep can find it and a human can read `error` to see why. Setting
     * `processed_at` here would mean "we are done with this", which is the
     * opposite of true.
     */
    async markFailed(id: string, message: string): Promise<void> {
      await db
        .update(webhookEvents)
        .set({ error: message.slice(0, 1000) })
        .where(eq(webhookEvents.id, id));
    },

    /**
     * Has this event's work actually finished?
     *
     * Distinct from "is the id present". The row is written when an event
     * is CLAIMED, so presence alone proves only that some container began.
     * `processed_at` is written after the work succeeded, so this is the
     * question worth asking before deciding a delivery is a duplicate.
     */
    async wasProcessed(id: string): Promise<boolean> {
      const [row] = await db
        .select({ processedAt: webhookEvents.processedAt })
        .from(webhookEvents)
        .where(eq(webhookEvents.id, id))
        .limit(1);

      return row?.processedAt != null;
    },

    async findById(id: string): Promise<WebhookEventRow | null> {
      const [row] = await db
        .select({
          id: webhookEvents.id,
          type: webhookEvents.type,
          processedAt: webhookEvents.processedAt,
          error: webhookEvents.error,
          createdAt: webhookEvents.createdAt,
        })
        .from(webhookEvents)
        .where(eq(webhookEvents.id, id))
        .limit(1);

      return row ?? null;
    },
  };
}

export type WebhookEventsRepository = ReturnType<
  typeof createWebhookEventsRepository
>;
