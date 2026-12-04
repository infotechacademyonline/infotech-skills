/**
 * _columns.ts
 * Column shapes that every table reuses, plus the one custom Postgres type
 * we need. Pure definitions, no side effects.
 * Called by: every file in src/db/schema.
 *
 * Blueprint section 10 lays down rules that apply to the whole database:
 * UUIDv7 ids, created_at and updated_at everywhere, soft delete on important
 * tables. Written out per table those rules drift — one table ends up with a
 * `timestamp` where its neighbour has a `timestamptz`, and nobody notices
 * until a date is an hour out. Defined once here, they cannot.
 */
import { sql } from 'drizzle-orm';
import { customType, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * The primary key for every table.
 *
 * Why UUIDv7 and not the obvious choices:
 *
 *   serial (1, 2, 3...)  leaks information. /orders/1834 tells a competitor
 *                        how many orders you have ever taken, and lets anyone
 *                        walk your data by counting upward.
 *   UUIDv4 (random)      safe to expose, but random. Rows written one after
 *                        another land in unrelated places in the index, so
 *                        the database rewrites pages all over the disk and
 *                        the index fragments as the table grows.
 *   UUIDv7               the first 48 bits are a millisecond timestamp, so
 *                        ids sort by creation time and new rows append to the
 *                        end of the index like a serial would. Still
 *                        unguessable, still safe in a URL.
 *
 * The default calls a `uuidv7()` SQL function. Postgres 18 ships one; we are
 * on 17.8, so the first migration defines it. Generating ids in the database
 * rather than in TypeScript means a seed script, a migration or a human at a
 * psql prompt all produce correct ids without importing our code.
 */
export const primaryId = () => uuid('id').primaryKey().default(sql`uuidv7()`);

/** A foreign key to another table's id. Not null, caller adds .references(). */
export const fkId = (name: string) => uuid(name).notNull();

/**
 * created_at / updated_at on every table.
 *
 * `withTimezone: true` is `timestamptz`, which stores an absolute instant.
 * Plain `timestamp` stores wall-clock digits with no timezone, so the same
 * value means different moments depending on who reads it — the kind of bug
 * that surfaces as "the sale ended an hour early in Lagos".
 *
 * updated_at is maintained by a database trigger, created in the first
 * migration, not by application code. Application code can forget; a trigger
 * fires for every UPDATE including ones typed by hand.
 */
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
};

/**
 * Soft delete, for tables where destroying a row would destroy history.
 *
 * A product someone bought in 2026 must still be nameable on their invoice in
 * 2030. Deleting the row would either break the order that points at it or
 * force us to copy its title into the order — so instead we mark it deleted
 * and filter it out of the shop. Every query against such a table must say
 * `where deleted_at is null`; forgetting to is the cost of this choice.
 */
export const softDelete = {
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
};

/**
 * Postgres `tsvector`: text pre-chopped into searchable, stemmed words.
 *
 * Drizzle has no builder for it, so we describe it ourselves. customType is
 * the escape hatch for any type Drizzle does not model — it only needs to
 * know what to call the type in SQL.
 */
export const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector';
  },
});
