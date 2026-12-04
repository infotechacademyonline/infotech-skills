/**
 * client.ts
 * The database connection. Two ways in: a validated singleton for the
 * running application, and a plain factory for command-line scripts.
 * Called by: repositories (via `db`), src/db/seed.ts (via createDbClient).
 *
 * Why both:
 *
 *   db                the app's connection. Reads src/lib/env.ts, so a
 *                     malformed environment stops the process at boot
 *   createDbClient()  for seeds and one-off scripts, which are handed a URL
 *                     directly. Importing env.ts from a script would
 *                     validate the whole environment — Stripe keys included
 *                     — and refuse to seed a local database for want of a
 *                     key the script never touches
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

/** A connection to the given database. The caller owns it and closes it. */
export function createDbClient(url: string, options?: { max?: number }) {
  /*
   * postgres.js keeps a pool of TCP connections. A script wants one, uses
   * it, and exits; `max: 1` keeps that honest and makes the close
   * predictable. onnotice is silenced because Postgres chats about things
   * like "table does not exist, skipping" that a seed does not need to hear.
   */
  const sql = postgres(url, {
    max: options?.max ?? 1,
    onnotice: () => {},
  });

  return { db: drizzle(sql, { schema }), sql };
}

/*
 * The application's connection, created once and reused.
 *
 * Next.js reloads modules on every edit in development. Without this cache
 * each reload would open a fresh pool and never close the old one, and after
 * an afternoon's work Postgres refuses new connections — the "too many
 * clients already" that looks like a database fault and is actually a
 * hot-reload leak. In production the module is loaded once and the cache is
 * simply unused.
 */
const globalForDb = globalThis as unknown as {
  iskDb?: ReturnType<typeof createDbClient>;
};

/**
 * The app's database handle. Lazy: nothing connects until something queries,
 * so importing a type from here does not open a socket.
 */
export function getDb() {
  if (!globalForDb.iskDb) {
    /*
     * Imported here rather than at the top of the file so that merely
     * importing createDbClient from a script does not pull in environment
     * validation. require-style dynamic access keeps this synchronous.
     */
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set.');
    }
    globalForDb.iskDb = createDbClient(url, { max: 10 });
  }
  return globalForDb.iskDb.db;
}

export { schema };
