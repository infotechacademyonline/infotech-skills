/**
 * server.ts
 * The entitlements feature's server-side public surface.
 * Called by: pages, route handlers, the guard, and later the Stripe webhook.
 *
 * Blueprint section 14: a feature is reached through its barrel, never by
 * importing its internals. So callers write `entitlements()` and stay
 * unaffected when the repository below is split, renamed or rewritten.
 */
import 'server-only';
import { getDb } from '@/db';
import { createEntitlementsRepository } from './server/entitlements.repository';
import { createEntitlementsService } from './server/entitlements.service';

/*
 * Built once per process, like catalog(). Not for speed - constructing these
 * is trivial - but so that every caller in one request shares one service
 * over one connection pool, rather than each building its own.
 */
let cached: ReturnType<typeof createEntitlementsService> | undefined;

/** The entitlements service, wired to the application's database. */
export function entitlements() {
  cached ??= createEntitlementsService(createEntitlementsRepository(getDb()));
  return cached;
}

export type { EntitlementRow } from './server/entitlements.repository';
export { requireEntitlement } from './server/guard';
