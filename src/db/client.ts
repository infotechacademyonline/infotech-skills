/**
 * client.ts
 * Builds a database connection from a URL. Nothing more.
 * Called by: src/db/index.ts (the app), src/db/seed.ts and tests (directly).
 *
 * This file deliberately knows nothing about where the URL came from. It
 * does not import src/lib/env.ts, so a command-line script or a test can use
 * it without triggering validation of the whole environment — a seed has no
 * business failing for want of a Stripe key.
 *
 * The application's validated, cached handle lives in src/db/index.ts.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export interface DbClientOptions {
  /** Pool size. Scripts and tests want 1; the app wants several. */
  max?: number;
}

/**
 * A connection to the given database.
 *
 * Returns both the Drizzle handle and the underlying postgres.js connection,
 * because the caller has to be able to close it. A script that never calls
 * `sql.end()` hangs forever at the point it looks finished: the pool keeps
 * the event loop alive and Node has no reason to exit.
 */
export function createDbClient(url: string, options: DbClientOptions = {}) {
  const sql = postgres(url, {
    max: options.max ?? 1,
    /*
     * Postgres emits notices for things like "table does not exist,
     * skipping". Useful interactively, noise in a script's output.
     */
    onnotice: () => {},
  });

  return { db: drizzle(sql, { schema }), sql };
}

/** The Drizzle handle type, for anything that takes a database as an argument. */
export type Db = ReturnType<typeof createDbClient>['db'];

export { schema };
