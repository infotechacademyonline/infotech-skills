import 'server-only';

/**
 * admin/server/search.ts
 * The one box at the top of the staff area: orders, products, people.
 * Called by: (admin)/admin/search/page.tsx.
 *
 * Three small queries rather than one clever union. A union would need
 * every branch to produce the same columns, so each row would carry four
 * nulls and the page would have to unpick which kind it was looking at.
 * Three typed lists cost one extra round trip and stay readable.
 *
 * ILIKE with a contains pattern, not full-text search. The shop has
 * nineteen products and hundreds of users; a tsvector index would be
 * machinery built for a problem nobody has yet, and ILIKE finds
 * "performance" inside "SQL Performance Workbook", which full-text
 * stemming would also do but with more apparatus in the way.
 */
import { and, eq, ilike, or, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { orders, products, users } from '@/db/schema';

export interface SearchHit {
  kind: 'order' | 'product' | 'person';
  href: string;
  title: string;
  detail: string;
}

export interface SearchResults {
  query: string;
  hits: SearchHit[];
  /** True when the query was too short to run. */
  tooShort: boolean;
}

const MIN_LENGTH = 2;
const PER_KIND = 8;

/**
 * Escape the wildcards, so a customer searching for "100%" finds that
 * and not every row. Without this, a lone % matches everything and the
 * page quietly turns into a full table dump.
 */
function contains(term: string): string {
  return `%${term.replace(/([\\%_])/g, '\\$1')}%`;
}

export async function searchAdmin(
  db: Db,
  rawQuery: string,
): Promise<SearchResults> {
  const query = rawQuery.trim();

  if (query.length < MIN_LENGTH) {
    return { query, hits: [], tooShort: true };
  }

  const pattern = contains(query);

  /*
   * "ISK-10486", "isk 10486" and "10486" should all find the same order.
   * Staff read the reference off a screen and retype it however they
   * like; insisting on the exact form would make the box useless for the
   * one thing it is most often asked.
   */
  const digits = query.replace(/\D+/g, '');
  const orderNumber = digits.length > 0 ? Number(digits) : null;

  const [orderRows, productRows, peopleRows] = await Promise.all([
    db
      .select({
        id: orders.id,
        number: orders.orderNumber,
        email: orders.email,
        status: orders.status,
      })
      .from(orders)
      .where(
        orderNumber !== null && Number.isSafeInteger(orderNumber)
          ? or(
              eq(orders.orderNumber, orderNumber),
              ilike(orders.email, pattern),
            )
          : ilike(orders.email, pattern),
      )
      .limit(PER_KIND),

    db
      .select({
        slug: products.slug,
        title: products.title,
        status: products.status,
      })
      .from(products)
      .where(
        and(
          sql`${products.deletedAt} is null`,
          or(ilike(products.title, pattern), ilike(products.slug, pattern)),
        ),
      )
      .limit(PER_KIND),

    db
      .select({ email: users.email, name: users.name, role: users.role })
      .from(users)
      .where(or(ilike(users.email, pattern), ilike(users.name, pattern)))
      .limit(PER_KIND),
  ]);

  const hits: SearchHit[] = [
    ...orderRows.map(
      (row): SearchHit => ({
        kind: 'order',
        href: `/admin/orders?q=${encodeURIComponent(String(row.number))}`,
        title: `ISK-${row.number}`,
        detail: `${row.email} · ${row.status}`,
      }),
    ),
    ...productRows.map(
      (row): SearchHit => ({
        kind: 'product',
        href: `/admin/products/${row.slug}`,
        title: row.title,
        detail: row.status,
      }),
    ),
    ...peopleRows.map(
      (row): SearchHit => ({
        kind: 'person',
        href: `/admin/members?email=${encodeURIComponent(row.email)}`,
        title: row.name ?? row.email,
        detail: `${row.email} · ${row.role}`,
      }),
    ),
  ];

  return { query, hits, tooShort: false };
}
