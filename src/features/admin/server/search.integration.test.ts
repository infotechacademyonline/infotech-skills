/**
 * search.integration.test.ts
 * The staff search box, against real PostgreSQL.
 *
 * The interesting cases are the ones where a query means something to
 * the database that it does not mean to the person typing: a bare `%`,
 * which ILIKE reads as "everything", and "ISK-10486", which is three
 * different strings depending on how it was retyped.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { orders, products, users } from '@/db/schema';
import { searchAdmin } from './search';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-search-';

class Rollback extends Error {}

describeIfDb('staff search - against real Postgres', () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    const client = createDbClient(DATABASE_URL as string);
    db = client.db;
    close = () => client.sql.end();
  });

  afterAll(async () => {
    await close();
  });

  async function inSnapshot(fn: (tx: Db) => Promise<void>): Promise<void> {
    try {
      await db.transaction(
        async (tx) => {
          await fn(tx as unknown as Db);
          throw new Rollback();
        },
        { isolationLevel: 'repeatable read' },
      );
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  }

  it('refuses a query too short to be a search', async () => {
    /*
     * One letter matches most of the shop. Running it would dump a few
     * hundred rows onto a page nobody can read, and look like a feature.
     */
    for (const query of ['', ' ', 'a']) {
      const result = await searchAdmin(db, query);

      expect(result.tooShort).toBe(true);
      expect(result.hits).toEqual([]);
    }
  });

  it('treats a bare wildcard as text, not as "everything"', async () => {
    /*
     * Unescaped, `%` in an ILIKE pattern matches every row, so this one
     * query would return the whole users table to whoever typed it.
     */
    const result = await searchAdmin(db, '%%');

    expect(result.tooShort).toBe(false);
    expect(result.hits).toEqual([]);
  });

  it('finds an order however the reference was retyped', async () => {
    await inSnapshot(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          email: `${PREFIX}buyer@example.test`,
          name: 'ZZ Search Buyer',
          emailVerified: true,
        })
        .returning({ id: users.id });

      const [order] = await tx
        .insert(orders)
        .values({
          userId: user?.id,
          email: `${PREFIX}buyer@example.test`,
          status: 'paid',
          subtotalCents: 1900,
          totalCents: 1900,
          currency: 'USD',
          stripePaymentIntentId: `pi_${PREFIX}1`,
        })
        .returning({ number: orders.orderNumber });

      const number = order?.number as number;

      /* All three are the same order to a person. */
      for (const query of [`ISK-${number}`, `isk ${number}`, String(number)]) {
        const result = await searchAdmin(tx, query);
        const found = result.hits.filter((hit) => hit.kind === 'order');

        expect(
          found.map((hit) => hit.title),
          query,
        ).toContain(`ISK-${number}`);
      }
    });
  });

  it('finds a product by a word in the middle of its title', async () => {
    await inSnapshot(async (tx) => {
      await tx.insert(products).values({
        slug: `${PREFIX}book`,
        title: 'ZZ Quantum Bagpipe Workbook',
        level: 'beginner',
        status: 'published',
      });

      const result = await searchAdmin(tx, 'bagpipe');
      const found = result.hits.filter((hit) => hit.kind === 'product');

      expect(found.map((hit) => hit.title)).toContain(
        'ZZ Quantum Bagpipe Workbook',
      );
    });
  });

  it('finds a person by name or by email', async () => {
    await inSnapshot(async (tx) => {
      await tx.insert(users).values({
        email: `${PREFIX}findme@example.test`,
        name: 'ZZ Findable Person',
        emailVerified: true,
      });

      for (const query of ['Findable', `${PREFIX}findme`]) {
        const result = await searchAdmin(tx, query);
        const found = result.hits.filter((hit) => hit.kind === 'person');

        expect(found.length, query).toBeGreaterThan(0);
      }
    });
  });

  it('does not return a deleted product', async () => {
    await inSnapshot(async (tx) => {
      await tx.insert(products).values({
        slug: `${PREFIX}gone`,
        title: 'ZZ Deleted Bagpipe Workbook',
        level: 'beginner',
        status: 'published',
        deletedAt: new Date(),
      });

      const result = await searchAdmin(tx, 'Deleted Bagpipe');

      expect(result.hits.filter((hit) => hit.kind === 'product')).toEqual([]);
    });
  });
});
