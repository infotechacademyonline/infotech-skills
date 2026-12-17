import 'server-only';

/**
 * admin/server.ts
 * Where the admin feature's pieces are joined to the real database.
 *
 * The repositories and services take their dependencies as arguments so
 * they can be tested without one. This file is the single place that
 * knows about the shared connection pool, which keeps that knowledge
 * out of everything above it.
 */
import { getDb } from '@/db';
import type { Db } from '@/db/client';
import { createEntitlementsRepository } from '@/features/entitlements/server/entitlements.repository';
import { createEntitlementsService } from '@/features/entitlements/server/entitlements.service';
import {
  createMembersRepository,
  createMembersService,
} from './server/members';
import {
  createAdminOrdersRepository,
  createAdminOrdersService,
} from './server/orders';
import { createAdminProductsRepository } from './server/products';

export type { MemberSummary, UserListRow } from './server/members';
export type { OrderListRow } from './server/orders';
export type { AdminStats, TopProduct } from './server/stats';

import { readRevenueSeries } from '@/features/orders/server/series';
import { readAdminStats } from './server/stats';

export type {
  ProductDetail,
  ProductListRow,
  ProductVersionRow,
} from './server/products';

/**
 * Member lookup, wired to the shared pool.
 *
 * Built on call rather than at module scope so that importing this file
 * does not open a connection, and so a test can supply its own `db`.
 */
export function members(db: Db = getDb()) {
  return createMembersService({
    members: createMembersRepository(db),
    entitlements: createEntitlementsService(createEntitlementsRepository(db)),
  });
}

/**
 * User directory and support controls, wired to the shared pool.
 *
 * `members()` remains as a private compatibility alias for older server
 * actions and tests; the admin surface is deliberately called `users`.
 */
export function users(db: Db = getDb()) {
  return members(db);
}

/**
 * Orders, as staff list them.
 */
export function adminOrders(db: Db = getDb()) {
  return createAdminOrdersService(createAdminOrdersRepository(db));
}

/**
 * The catalogue, as staff manage it.
 */
/**
 * The staff dashboard's figures.
 *
 * A plain function rather than a service object: it answers one question
 * and holds no state, so wrapping it in a class would add a noun without
 * adding a thought. `now` is passed through for the tests.
 */
export function adminStats(db: Db = getDb()) {
  return {
    read: (now?: Date) => readAdminStats(db, now),
    /** Day-by-day takings for the dashboard's charts. See server/series. */
    series: (now?: Date, days?: number) => readRevenueSeries(db, now, days),
  };
}

export function adminProducts(db: Db = getDb()) {
  return createAdminProductsRepository(db);
}
