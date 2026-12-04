/**
 * server.ts
 * The catalog's server-only entry point.
 * Called by: server components and route handlers. Never a client component.
 *
 * Split out from index.ts so that importing a type or a component from the
 * feature does not drag the PostgreSQL driver into the browser bundle -
 * see the note in index.ts for the build error that taught us this.
 *
 * `import 'server-only'` is the enforcement. It is a package whose browser
 * build does nothing but throw, so if a client component ever imports this
 * file the BUILD fails with a clear message, instead of the bundler
 * quietly trying to resolve Node built-ins and producing the baffling
 * "Can't resolve 'diagnostics_channel'". A convention nobody can break by
 * accident beats a convention written in a comment.
 */
import 'server-only';
import { getDb } from '@/db';
import { createCatalogRepository } from './server/catalog.repository';
import { createCatalogService } from './server/catalog.service';

/*
 * Wired lazily, and cached for the process.
 *
 * Lazy because importing from this file must not open a database
 * connection as a side effect. Cached because rebuilding the repository
 * and service objects on every request would allocate for no reason -
 * they hold no per-request state, only the shared pool.
 */
let cached: ReturnType<typeof createCatalogService> | undefined;

/** The catalog service, wired to the application's database. */
export function catalog() {
  cached ??= createCatalogService(createCatalogRepository(getDb()));
  return cached;
}
