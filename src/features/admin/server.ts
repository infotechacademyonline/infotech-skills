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

export type { MemberSummary } from './server/members';
export type { OrderListRow } from './server/orders';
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
 * Orders, as staff list them.
 */
export function adminOrders(db: Db = getDb()) {
  return createAdminOrdersService(createAdminOrdersRepository(db));
}

/**
 * The catalogue, as staff manage it.
 */
export function adminProducts(db: Db = getDb()) {
  return createAdminProductsRepository(db);
}
