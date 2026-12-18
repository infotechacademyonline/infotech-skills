import 'server-only';

/**
 * admin/server/people-board.ts
 * Customers and staff as the Users page shows them: what they have
 * spent, what they can open, and when they arrived.
 *
 * Separate from members.ts, which owns roles and entitlements. This
 * module only READS, and only the shape this one screen draws.
 */

import { and, count, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  downloadEvents,
  entitlements,
  orders,
  products,
  users,
} from '@/db/schema';

/** Why the person's access looks the way it does, in one phrase. */
export type AccessKind =
  | 'buyer'
  | 'free'
  | 'payment_failed'
  | 'member'
  | 'none';

export interface PersonRow {
  id: string;
  name: string | null;
  email: string;
  role: string;
  emailVerified: boolean;
  createdAt: Date;
  spentCents: number;
  ownedCount: number;
  access: AccessKind;
  failedCount: number;
}

export interface PersonDetail extends PersonRow {
  owned: { title: string; slug: string; boughtAt: Date | null }[];
  downloadsUsed: number;
  downloadLimit: number | null;
}

export type PeopleView = 'customers' | 'buyers' | 'members' | 'staff';

const STAFF_ROLES = ['owner', 'admin', 'editor', 'support'];

/**
 * Money this person has actually paid.
 *
 * Only the statuses where the shop kept the money: a failed payment is
 * not revenue, and counting it would tell staff a customer had spent
 * money they were never charged.
 */
const SPENT = sql<number>`(
  select coalesce(sum(o.total_cents), 0)::int
  from orders o
  where o.user_id = users.id
    and o.status in ('paid', 'partially_refunded')
)`;

const OWNED = sql<number>`(
  select count(*)::int from entitlements e
  where e.user_id = users.id and e.revoked_at is null
)`;

const FAILED = sql<number>`(
  select count(*)::int from orders o
  where o.user_id = users.id and o.status = 'failed'
)`;

function accessOf(row: {
  role: string;
  spentCents: number;
  ownedCount: number;
  failedCount: number;
}): AccessKind {
  if (STAFF_ROLES.includes(row.role)) return 'member';
  if (row.spentCents > 0) return 'buyer';
  /*
   * Order matters here. Somebody who has a free workbook AND a failed
   * payment is told about the failure: that is the one a human needs to
   * act on, and "Free" would bury it.
   */
  if (row.failedCount > 0) return 'payment_failed';
  if (row.ownedCount > 0) return 'free';
  return 'none';
}

function viewFilter(view: PeopleView) {
  if (view === 'staff')
    return sql`${users.role} in ('owner','admin','editor','support')`;
  if (view === 'buyers') return sql`${SPENT} > 0`;
  if (view === 'members') return sql`${OWNED} > 0`;
  /* "Customers" means everybody who is not staff. */
  return sql`${users.role} not in ('owner', 'admin', 'editor', 'support')`;
}

export async function readPeopleCounts(
  db: Db,
): Promise<Record<PeopleView, number>> {
  const [row] = await db
    .select({
      customers: sql<number>`count(*) filter (
        where ${users.role} not in ('owner','admin','editor','support')
      )::int`,
      staff: sql<number>`count(*) filter (
        where ${users.role} in ('owner','admin','editor','support')
      )::int`,
      buyers: sql<number>`count(*) filter (where ${SPENT} > 0)::int`,
      members: sql<number>`count(*) filter (where ${OWNED} > 0)::int`,
    })
    .from(users);

  return {
    customers: row?.customers ?? 0,
    buyers: row?.buyers ?? 0,
    members: row?.members ?? 0,
    staff: row?.staff ?? 0,
  };
}

export async function readPeople(
  db: Db,
  input: { view: PeopleView; query: string; limit: number; offset: number },
): Promise<{ rows: PersonRow[]; total: number }> {
  const filters = [viewFilter(input.view)];
  const term = input.query.trim();

  if (term !== '') {
    const pattern = `%${term.replace(/([\\%_])/g, '\\$1')}%`;
    filters.push(
      sql`(${users.email} ilike ${pattern} or ${users.name} ilike ${pattern})`,
    );
  }

  const where = and(...filters);

  const [counted] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(users)
    .where(where);

  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      emailVerified: users.emailVerified,
      createdAt: users.createdAt,
      spentCents: SPENT,
      ownedCount: OWNED,
      failedCount: FAILED,
    })
    .from(users)
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(input.limit)
    .offset(input.offset);

  return {
    rows: rows.map((row) => ({ ...row, access: accessOf(row) })),
    total: counted?.total ?? 0,
  };
}

export async function readPerson(
  db: Db,
  id: string,
): Promise<PersonDetail | null> {
  const [person] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      emailVerified: users.emailVerified,
      createdAt: users.createdAt,
      spentCents: SPENT,
      ownedCount: OWNED,
      failedCount: FAILED,
    })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);

  if (!person) return null;

  const owned = await db
    .select({
      title: products.title,
      slug: products.slug,
      boughtAt: orders.createdAt,
    })
    .from(entitlements)
    .innerJoin(products, eq(products.id, entitlements.productId))
    .leftJoin(orders, eq(orders.id, entitlements.orderId))
    .where(and(eq(entitlements.userId, id), isNull(entitlements.revokedAt)))
    .orderBy(desc(entitlements.createdAt))
    .limit(20);

  /*
   * Every download this person has ever taken, across everything they
   * own. The panel labels it that way. A per-product figure would need
   * a product to be chosen first, and this card is about the person.
   */
  const [fetched] = await db
    .select({ n: count() })
    .from(downloadEvents)
    .where(eq(downloadEvents.userId, id));

  /* The tightest limit among the things they own: the one they will
     hit first, which is the one support is asked about. */
  const [limit] = await db
    .select({ lowest: sql<number | null>`min(${products.downloadLimit})` })
    .from(entitlements)
    .innerJoin(products, eq(products.id, entitlements.productId))
    .where(and(eq(entitlements.userId, id), isNull(entitlements.revokedAt)));

  return {
    ...person,
    access: accessOf(person),
    owned,
    downloadsUsed: fetched?.n ?? 0,
    downloadLimit: limit?.lowest ?? null,
  };
}

/** How many people signed up in the window, for the page's figures. */
export async function readSignupCount(db: Db, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(users)
    /* gte(), not a raw sql fragment: postgres-js cannot bind a Date
       as a bare parameter inside one and throws at query time. */
    .where(gte(users.createdAt, since));

  return row?.n ?? 0;
}
