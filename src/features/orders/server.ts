/**
 * server.ts
 * The orders feature's server-side public surface.
 * Called by: checkout, the Stripe webhook, and the account pages.
 *
 * Blueprint section 14: a feature is reached through its barrel, never by
 * importing its internals. Callers write `orders()` and stay unaffected when
 * the repositories below are split, renamed or rewritten.
 */
import 'server-only';
import { getDb } from '@/db';
import { createOrdersRepository } from './server/orders.repository';
import { createOrdersService } from './server/orders.service';
import { createPricingRepository } from './server/pricing.repository';

/*
 * Built once per process, like catalog() and entitlements(). Not for speed -
 * constructing these is trivial - but so that every caller in one request
 * shares one service over one connection pool, rather than each building its
 * own.
 */
let cached: ReturnType<typeof createOrdersService> | undefined;

/** The orders service, wired to the application's database. */
export function orders() {
  const db = getDb();
  cached ??= createOrdersService(
    createOrdersRepository(db),
    createPricingRepository(db),
  );
  return cached;
}

export type {
  NewOrder,
  NewOrderItem,
  OrderItemRow,
  OrderRow,
} from './server/orders.repository';
export type { Quote } from './server/orders.service';
export { OrderError } from './server/orders.service';
export type { PurchasableLine } from './server/pricing.repository';
