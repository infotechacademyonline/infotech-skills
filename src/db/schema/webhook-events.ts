/**
 * webhook-events.ts
 * Every Stripe event we have ever received, by Stripe's own id. The whole of
 * our idempotency strategy, and nothing else.
 * Called by: src/db/schema/index.ts and the Stripe webhook route.
 *
 * Split out of orders.ts because it does a different job. Orders are money;
 * this is a ledger of messages, and it would still be needed if Stripe only
 * ever sent us events that had nothing to do with a sale.
 */
import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { timestamps } from './_columns';

/**
 * Every Stripe event we have ever received, by Stripe's own id.
 *
 * This is the whole of our idempotency strategy and it is deliberately dull.
 * The primary key is Stripe's event id — `evt_1Abc...` — so processing an
 * event begins with an INSERT. If the insert succeeds this is the first time
 * we have seen it. If it violates the primary key we have seen it before and
 * there is nothing to do. The database decides, under concurrency, without a
 * lock we have to remember to take.
 *
 * Why that beats checking the order's status instead: two deliveries of the
 * same event can arrive milliseconds apart and be handled by two containers
 * at once. Both would read `pending`, both would decide to grant access, and
 * the entitlements unique index would turn the loser into a 500 that Stripe
 * then retries. Keying on the event id stops the second one before it does
 * any work.
 */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    /**
     * Stripe's event id, not a UUID of ours. Text, because it is Stripe's
     * format and we must store it exactly as sent.
     *
     * Note this is the one table in the database whose primary key is not a
     * uuidv7 — because its purpose is to be the SAME value Stripe used. An
     * id of our own would need a unique index on Stripe's anyway, and then
     * the real key would be the index rather than the key.
     */
    id: text('id').primaryKey(),

    /** e.g. `checkout.session.completed`. Kept for debugging and metrics. */
    type: text('type').notNull(),

    /**
     * When we finished handling it. Null means received but not yet done —
     * either in flight, or crashed part-way, which is exactly the set the
     * reconciliation job needs to find.
     */
    processedAt: timestamp('processed_at', { withTimezone: true }),

    /** Why it failed, if it did. Read by support before anyone reads logs. */
    error: text('error'),

    /*
     * created_at serves as blueprint section 10's `received_at`; a second
     * column holding the same instant would be two places to disagree.
     */
    ...timestamps,
  },
  (t) => [
    /*
     * Partial, on the unfinished ones. That set should be empty almost
     * always, which makes this index tiny and the "what is stuck?" query
     * instant — rather than a scan of every event we have ever seen.
     */
    index('webhook_events_unprocessed_idx')
      .on(t.createdAt)
      .where(sql`${t.processedAt} is null`),
  ],
);
