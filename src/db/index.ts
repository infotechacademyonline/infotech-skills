/**
 * index.ts
 * The application's database handle: one connection pool, validated
 * configuration, reused across requests.
 * Called by: src/features/&ast;/server/&ast;.repository.ts via `getDb()`.
 *
 * Importing this module pulls in src/lib/env.ts, so the DATABASE_URL behind
 * it has been through the Zod schema and the cross-variable invariants. That
 * is right for the running application and wrong for a seed script or a
 * test, which import src/db/client.ts and pass a URL themselves.
 *
 * Two files, because the difference is not stylistic: it decides whether a
 * missing Stripe key can stop you seeding a local database.
 */
import { env } from '@/lib/env';
import { createDbClient } from './client';

/*
 * Next.js re-evaluates modules on every edit in development. Without a cache
 * that survives reloads, each save opens a new pool and abandons the old
 * one; after an afternoon's work Postgres starts refusing connections with
 * "too many clients already". It looks like a database fault and is actually
 * a hot-reload leak.
 *
 * globalThis survives module reloads because it is the realm's own object,
 * not part of the module registry. In production the module loads once and
 * this costs nothing.
 */
const globalForDb = globalThis as unknown as {
  iskDb?: ReturnType<typeof createDbClient>;
};

/**
 * The app's database handle.
 *
 * A function rather than a top-level `export const db`, so that nothing
 * connects merely because a module was imported. A route that imports a type
 * from a repository should not open a socket.
 */
export function getDb() {
  globalForDb.iskDb ??= createDbClient(env.DATABASE_URL, { max: 10 });
  return globalForDb.iskDb.db;
}

export type { Db } from './client';
