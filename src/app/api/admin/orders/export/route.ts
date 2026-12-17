/**
 * api/admin/orders/export/route.ts
 * The Export CSV button on the orders page.
 *
 * A route rather than a server action because the browser has to be
 * handed a file. Actions return data to React; only a response with
 * Content-Disposition makes something land in Downloads.
 */

import { desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { orders, users } from '@/db/schema';
import { requireStaff } from '@/features/admin/server/guard';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

/** Enough to reconcile a year without handing over the whole table. */
const MAX_ROWS = 5000;

export async function GET(): Promise<Response> {
  /*
   * Guarded here, not by the layout. A route handler is not inside the
   * admin layout at all - it is reached directly by URL - so a reader
   * who assumed the rail's guard covers it would be publishing every
   * customer's email address to anyone who guessed the path.
   */
  await requireStaff();

  const rows = await getDb()
    .select({
      number: orders.orderNumber,
      createdAt: orders.createdAt,
      email: orders.email,
      name: users.name,
      status: orders.status,
      subtotalCents: orders.subtotalCents,
      totalCents: orders.totalCents,
      currency: orders.currency,
    })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .orderBy(desc(orders.createdAt))
    .limit(MAX_ROWS);

  const body = toCsv(
    [
      'reference',
      'placed_at',
      'email',
      'name',
      'status',
      'subtotal',
      'total',
      'currency',
    ],
    rows.map((row) => [
      `ISK-${row.number}`,
      row.createdAt,
      row.email,
      row.name ?? '',
      row.status,
      (row.subtotalCents / 100).toFixed(2),
      (row.totalCents / 100).toFixed(2),
      row.currency.toUpperCase(),
    ]),
  );

  const stamp = new Date().toISOString().slice(0, 10);

  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="infotech-orders-${stamp}.csv"`,
      /* Customer data. Never kept by a proxy or the browser's cache. */
      'cache-control': 'no-store, private',
    },
  });
}
