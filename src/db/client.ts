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
  /*
   * Prepared statements, and when they have to go.
   *
   * A serverless host (Vercel, Lambda) runs many short-lived copies of the
   * app, so each one opening its own database connections exhausts Postgres
   * long before traffic does. The answer is a connection POOLER - PgBouncer,
   * or the pooled endpoint Neon and Supabase give you - which hands one real
   * connection to whichever copy needs it next.
   *
   * In transaction mode a pooler can give the next query a different real
   * connection, and a PREPARED statement lives on the connection that
   * created it. So prepared statements must be turned off against a pooler
   * or queries fail, intermittently, with "prepared statement does not
   * exist" - the worst kind of bug, because it depends on which connection
   * you happened to land on.
   *
   * Driven by the URL rather than guessed: add `?pgbouncer=true` to a pooled
   * connection string (the convention other tools use too). Directly against
   * Postgres, prepared statements stay on, which is where they help.
   */
  /*
   * `url ?? ''`, and the reason is a build that failed in CI the first time
   * this shipped.
   *
   * The signature says `url: string` and TypeScript believes it, but a
   * production BUILD runs with SKIP_ENV_VALIDATION=true - deliberately,
   * since the image must be buildable without real secrets - and with
   * validation off, `env.DATABASE_URL` is whatever `process.env` holds,
   * which during a build is nothing. Next then evaluates this module while
   * prerendering /shop, and `undefined.includes(...)` took the whole build
   * down.
   *
   * The lesson is narrower than "guard your inputs": any value read from
   * the environment may be absent AT BUILD TIME however required it is at
   * runtime, because the thing that enforces required is switched off.
   */
  const pooled = (url ?? '').includes('pgbouncer=true');

  const sql = postgres(url, {
    max: options.max ?? 1,
    ...(pooled ? { prepare: false } : {}),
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
