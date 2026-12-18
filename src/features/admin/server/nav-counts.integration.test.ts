/**
 * nav-counts.integration.test.ts
 * The badges on the admin rail, against real PostgreSQL.
 *
 * These are written against the real engine for a specific reason. The
 * "needs a file" badge is a NOT EXISTS correlated on products.id, and
 * Drizzle renders an embedded column UNQUALIFIED when the outer query
 * has no joins. Inside the subquery Postgres then resolves that bare
 * name against the subquery's own table first, so the correlation
 * silently compares the wrong columns - no error, just a number that is
 * always wrong in the same direction. The catalogue summary shipped
 * with exactly that bug.
 *
 * A badge nobody can trust is worse than no badge: it trains the person
 * reading it to ignore the rail.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { orders, products, productVersions, users } from '@/db/schema';
import { readNavCounts } from './dashboard';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-nav-';

class Rollback extends Error {}

describeIfDb('the rail badges - against real Postgres', () => {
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

  async function makeProduct(
    tx: Db,
    tag: string,
    status: 'published' | 'draft',
    withCurrentFile: boolean,
  ): Promise<void> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        status,
      })
      .returning({ id: products.id });

    if (withCurrentFile) {
      await tx.insert(productVersions).values({
        productId: (product as { id: string }).id,
        versionLabel: '1.0',
        storageKey: `${PREFIX}${tag}.pdf`,
        isCurrent: true,
      });
    }
  }

  it('does not count a published workbook that already has its file', async () => {
    await inSnapshot(async (tx) => {
      const before = await readNavCounts(tx);

      await makeProduct(tx, 'has-file', 'published', true);

      const after = await readNavCounts(tx);

      /*
       * The assertion that catches the unqualified correlation. With
       * the columns compared wrongly the NOT EXISTS is true for every
       * row, so this product counts as missing a file and the badge
       * goes up by one. It must not.
       */
      expect(after.productsNeedingFile).toBe(before.productsNeedingFile);
    });
  });

  it('counts a published workbook with no file', async () => {
    await inSnapshot(async (tx) => {
      const before = await readNavCounts(tx);

      await makeProduct(tx, 'no-file', 'published', false);

      const after = await readNavCounts(tx);

      expect(after.productsNeedingFile).toBe(before.productsNeedingFile + 1);
    });
  });

  it('leaves drafts alone', async () => {
    await inSnapshot(async (tx) => {
      const before = await readNavCounts(tx);

      await makeProduct(tx, 'draft', 'draft', false);

      const after = await readNavCounts(tx);

      /* A draft with no file is a workbook being written, not a
         customer-facing problem. Badging it would make the number
         permanent background noise. */
      expect(after.productsNeedingFile).toBe(before.productsNeedingFile);
    });
  });

  it('counts failed orders and nothing else as needing a look', async () => {
    await inSnapshot(async (tx) => {
      const before = await readNavCounts(tx);

      const [user] = await tx
        .insert(users)
        .values({
          name: `${PREFIX}buyer`,
          email: `${PREFIX}buyer@example.test`,
          emailVerified: true,
        })
        .returning({ id: users.id });

      const userId = (user as { id: string }).id;

      await tx.insert(orders).values({
        userId,
        email: `${PREFIX}buyer@example.test`,
        status: 'failed',
        subtotalCents: 2900,
        totalCents: 2900,
        currency: 'USD',
      });

      await tx.insert(orders).values({
        userId,
        email: `${PREFIX}buyer@example.test`,
        status: 'paid',
        stripePaymentIntentId: `pi_${PREFIX}ok`,
        subtotalCents: 2900,
        totalCents: 2900,
        currency: 'USD',
      });

      const after = await readNavCounts(tx);

      expect(after.ordersNeedingLook).toBe(before.ordersNeedingLook + 1);
    });
  });
});
