import 'server-only';

/**
 * admin/server/order-board.ts
 * Orders as the staff page shows them: the four figures at the top, the
 * filtered list, and the one order somebody has opened.
 *
 * Separate from orders.ts, which is the paging repository the rest of
 * the app uses. This module exists to answer the questions THIS screen
 * asks - "how much came in", "which ones failed", "what happened to
 * this order" - and keeping them apart stops the shared repository
 * growing a method per screen.
 *
 * Plain functions over a Db, like dashboard.ts. Easy to call from a
 * test with a transaction that rolls back.
 */

import {
  and,
  countDistinct,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  or,
  sql,
} from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  downloadEvents,
  entitlements,
  orderItems,
  orders,
  products,
  users,
} from '@/db/schema';
import type { OrderStatus } from '@/features/orders/status';

/** Statuses where the shop kept at least some of the money. */
export const EARNING: OrderStatus[] = ['paid', 'partially_refunded'];

export interface OrderRow {
  id: string;
  number: number;
  customerName: string | null;
  email: string;
  productTitle: string | null;
  itemCount: number;
  status: OrderStatus;
  totalCents: number;
  currency: string;
  createdAt: Date;
}

export interface OrderBoardSummary {
  grossCents: number;
  paid: number;
  failed: number;
  free: number;
  refunded: number;
  refundedCents: number;
  total: number;
}

export interface OrderLine {
  title: string;
  slug: string | null;
  quantity: number;
  unitAmountCents: number;
}

export interface OrderDetail extends OrderRow {
  lines: OrderLine[];
  subtotalCents: number;
  /** How many times the buyer has fetched a file from this order. */
  downloadsUsed: number;
  downloadLimit: number | null;
  /** Access still live, i.e. not revoked by a refund. */
  hasAccess: boolean;
}

/** `null` means no narrowing; the view names map onto real statuses. */
export type OrderView = 'all' | 'paid' | 'failed' | 'free' | 'refunded';

function viewFilter(view: OrderView) {
  if (view === 'paid') return eq(orders.status, 'paid');
  if (view === 'failed') return eq(orders.status, 'failed');
  if (view === 'refunded')
    return or(
      eq(orders.status, 'refunded'),
      eq(orders.status, 'partially_refunded'),
    );
  /*
   * "Free" is not a status. It is a paid order that cost nothing, which
   * is how a free workbook reaches somebody's library, and staff look
   * for them separately because no money moved and no refund applies.
   */
  if (view === 'free')
    return and(eq(orders.status, 'paid'), eq(orders.totalCents, 0));
  return undefined;
}

/**
 * The title to show beside a customer's name.
 *
 * Only when the order holds exactly one product. With two, any single
 * title is a lie by omission - the row would name one workbook and
 * quietly hide the other - so the page shows the count instead.
 */
const SINGLE_TITLE = sql<string | null>`(
  select case when count(*) = 1 then min(p.title) end
  from order_items oi
  join products p on p.id = oi.product_id
  where oi.order_id = orders.id
)`;

const ITEM_COUNT = sql<number>`(
  select coalesce(sum(oi.quantity), 0)::int
  from order_items oi where oi.order_id = orders.id
)`;

export async function readOrderSummary(
  db: Db,
  since: Date,
): Promise<OrderBoardSummary> {
  const [row] = await db
    .select({
      grossCents: sql<number>`coalesce(sum(${orders.totalCents}) filter (
        where ${orders.status} in ('paid', 'partially_refunded')
      ), 0)::int`,
      refundedCents: sql<number>`coalesce(sum(${orders.totalCents}) filter (
        where ${orders.status} = 'refunded'
      ), 0)::int`,
      paid: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
      failed: sql<number>`count(*) filter (where ${orders.status} = 'failed')::int`,
      refunded: sql<number>`count(*) filter (
        where ${orders.status} in ('refunded', 'partially_refunded')
      )::int`,
      free: sql<number>`count(*) filter (
        where ${orders.status} = 'paid' and ${orders.totalCents} = 0
      )::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(orders)
    .where(gte(orders.createdAt, since));

  return {
    grossCents: row?.grossCents ?? 0,
    refundedCents: row?.refundedCents ?? 0,
    paid: row?.paid ?? 0,
    failed: row?.failed ?? 0,
    refunded: row?.refunded ?? 0,
    free: row?.free ?? 0,
    total: row?.total ?? 0,
  };
}

/** Counts for the filter pills: the whole table, not the current page. */
export async function readOrderViewCounts(
  db: Db,
): Promise<Record<OrderView, number>> {
  const [row] = await db
    .select({
      all: sql<number>`count(*)::int`,
      paid: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
      failed: sql<number>`count(*) filter (where ${orders.status} = 'failed')::int`,
      free: sql<number>`count(*) filter (
        where ${orders.status} = 'paid' and ${orders.totalCents} = 0
      )::int`,
      refunded: sql<number>`count(*) filter (
        where ${orders.status} in ('refunded', 'partially_refunded')
      )::int`,
    })
    .from(orders);

  return {
    all: row?.all ?? 0,
    paid: row?.paid ?? 0,
    failed: row?.failed ?? 0,
    free: row?.free ?? 0,
    refunded: row?.refunded ?? 0,
  };
}

export async function readOrders(
  db: Db,
  input: { view: OrderView; query: string; limit: number; offset: number },
): Promise<{ rows: OrderRow[]; total: number }> {
  const filters = [viewFilter(input.view)].filter(Boolean);

  const term = input.query.trim();

  if (term !== '') {
    /* Escaped, or a typed % would match every order in the shop. */
    const pattern = `%${term.replace(/([\\%_])/g, '\\$1')}%`;
    const digits = term.replace(/\D+/g, '');
    const parts = [ilike(orders.email, pattern)];

    if (digits !== '' && Number.isSafeInteger(Number(digits))) {
      parts.push(eq(orders.orderNumber, Number(digits)));
    }

    filters.push(or(...parts));
  }

  const where = filters.length > 0 ? and(...filters) : undefined;

  const [counted] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(orders)
    .where(where);

  const rows = await db
    .select({
      id: orders.id,
      number: orders.orderNumber,
      customerName: users.name,
      email: orders.email,
      productTitle: SINGLE_TITLE,
      itemCount: ITEM_COUNT,
      status: orders.status,
      totalCents: orders.totalCents,
      currency: orders.currency,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .where(where)
    .orderBy(desc(orders.createdAt))
    .limit(input.limit)
    .offset(input.offset);

  return { rows: rows as OrderRow[], total: counted?.total ?? 0 };
}

export async function readOrderDetail(
  db: Db,
  orderNumber: number,
): Promise<OrderDetail | null> {
  const [order] = await db
    .select({
      id: orders.id,
      number: orders.orderNumber,
      customerName: users.name,
      email: orders.email,
      productTitle: SINGLE_TITLE,
      itemCount: ITEM_COUNT,
      status: orders.status,
      totalCents: orders.totalCents,
      subtotalCents: orders.subtotalCents,
      currency: orders.currency,
      createdAt: orders.createdAt,
      userId: orders.userId,
    })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1);

  if (!order) return null;

  const lines = await db
    .select({
      productId: orderItems.productId,
      title: products.title,
      slug: products.slug,
      quantity: orderItems.quantity,
      unitAmountCents: orderItems.unitAmountCents,
    })
    .from(orderItems)
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, order.id));

  /*
   * Counted per customer and product, because that is what the
   * download log actually records - it has no order column.
   *
   * So for somebody who bought the same workbook twice this number is
   * their total across both orders, not this order's share. The panel
   * labels it "by this customer" rather than pretending otherwise;
   * inventing a per-order split from data that does not exist would be
   * worse than naming what is counted.
   */
  const productIds = lines
    .map((line) => line.productId)
    .filter((id): id is string => id !== null);

  const [used] =
    order.userId && productIds.length > 0
      ? await db
          .select({ n: countDistinct(downloadEvents.id) })
          .from(downloadEvents)
          .where(
            and(
              eq(downloadEvents.userId, order.userId),
              inArray(downloadEvents.productId, productIds),
            ),
          )
      : [{ n: 0 }];

  const [live] = await db
    .select({ n: countDistinct(entitlements.id) })
    .from(entitlements)
    .where(
      and(
        eq(entitlements.orderId, order.id),
        sql`${entitlements.revokedAt} is null`,
      ),
    );

  const [limit] = await db
    .select({ downloadLimit: products.downloadLimit })
    .from(orderItems)
    .leftJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, order.id))
    .limit(1);

  return {
    id: order.id,
    number: order.number,
    customerName: order.customerName,
    email: order.email,
    productTitle: order.productTitle,
    itemCount: order.itemCount,
    status: order.status,
    totalCents: order.totalCents,
    subtotalCents: order.subtotalCents,
    currency: order.currency,
    createdAt: order.createdAt,
    lines: lines.map((line) => ({
      title: line.title ?? 'Removed product',
      slug: line.slug,
      quantity: line.quantity,
      unitAmountCents: line.unitAmountCents,
    })),
    downloadsUsed: used?.n ?? 0,
    downloadLimit: limit?.downloadLimit ?? null,
    hasAccess: (live?.n ?? 0) > 0,
  };
}
