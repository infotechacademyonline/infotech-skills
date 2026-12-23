/**
 * catalogue-summary.integration.test.ts
 * The four figures above the catalogue, against real PostgreSQL.
 *
 * These exist because the header and the table below it are computed
 * two different ways - the header counts in SQL across the whole shop,
 * the rows carry a flag worked out per product - and two ways of
 * counting the same thing is exactly where a screen starts contradicting
 * itself. The first run of this file caught precisely that.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import {
  entitlements,
  orderItems,
  orders,
  prices,
  productBonuses,
  products,
  productVersions,
} from '@/db/schema';
import { createAdminProductsRepository } from './products';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-sum-';

class Rollback extends Error {}

describeIfDb('the catalogue summary - against real Postgres', () => {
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

  /** A product, optionally with a file marked current. */
  async function make(
    tx: Db,
    name: string,
    status: 'published' | 'draft',
    withCurrentFile: boolean,
    amountCents: number | null = null,
  ): Promise<string> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${name}`,
        title: `ZZ ${name}`,
        level: 'beginner',
        status,
      })
      .returning({ id: products.id });

    const id = product?.id as string;

    if (withCurrentFile) {
      await tx.insert(productVersions).values({
        productId: id,
        versionLabel: '1.0',
        isCurrent: true,
        storageKey: `${PREFIX}${name}/1.0.pdf`,
      });
    }

    if (amountCents !== null) {
      await tx.insert(prices).values({
        productId: id,
        amountCents,
        currency: 'USD',
        interval: 'one_time',
        active: true,
      });
    }

    return id;
  }

  it('leaves withdrawn workbooks out of both the rows and the figures', async () => {
    await inSnapshot(async (tx) => {
      const repository = createAdminProductsRepository(tx);

      const before = await repository.summary();
      const beforeRows = await repository.list();

      /*
       * A published product that was withdrawn. summary() has always
       * excluded these; list() did not, so the table showed a workbook
       * the figures above it refused to count. It surfaced as a
       * one-off failure of the agreement test above, and only when
       * another test file happened to have a product soft-deleted at
       * the same moment - which is no way to find out.
       */
      await tx.insert(products).values({
        slug: `${PREFIX}withdrawn`,
        title: 'ZZ Withdrawn Workbook',
        level: 'beginner',
        status: 'published',
        deletedAt: new Date(),
      });

      const after = await repository.summary();
      const afterRows = await repository.list();

      expect(after.total).toBe(before.total);
      expect(after.onSale).toBe(before.onSale);
      expect(after.missingFile).toBe(before.missingFile);
      expect(afterRows).toHaveLength(beforeRows.length);
      expect(
        afterRows.some((row) => row.title === 'ZZ Withdrawn Workbook'),
      ).toBe(false);
    });
  });

  it('will not open a withdrawn workbook for editing', async () => {
    await inSnapshot(async (tx) => {
      const repository = createAdminProductsRepository(tx);

      await tx.insert(products).values({
        slug: `${PREFIX}gone`,
        title: 'ZZ Gone Workbook',
        level: 'beginner',
        status: 'published',
        deletedAt: new Date(),
      });

      /* Editing one is an edit that silently goes nowhere. */
      expect(await repository.detail(`${PREFIX}gone`)).toBeNull();
    });
  });

  it('agrees with the row flags about what is ready', async () => {
    await inSnapshot(async (tx) => {
      const repository = createAdminProductsRepository(tx);

      await make(tx, 'ready', 'published', true);
      await make(tx, 'broken', 'published', false);
      await make(tx, 'draft', 'draft', false);

      const summary = await repository.summary();
      /*
       * Every row, not just the fixture's. The invariant under test is
       * that the header and the table agree about the WHOLE shop, and
       * narrowing either side to the rows this test made would compare
       * two different questions and pass regardless.
       */
      const rows = await repository.list();

      /*
       * The header and the table must never disagree. A card reading
       * "Ready to deliver 0" above a row badged Ready is the kind of
       * contradiction that makes people stop believing the whole page -
       * and it is what this file caught the first time it ran.
       */
      const readyRows = rows.filter(
        (row) => row.status === 'published' && row.hasCurrentVersion,
      ).length;
      const missingRows = rows.filter(
        (row) => row.status === 'published' && !row.hasCurrentVersion,
      ).length;

      expect(summary.readyToDeliver).toBe(readyRows);
      expect(summary.missingFile).toBe(missingRows);
      /* The fixture put one of each in, so neither side can be zero -
         an agreement of 0 and 0 would prove nothing. */
      expect(readyRows).toBeGreaterThanOrEqual(1);
      expect(missingRows).toBeGreaterThanOrEqual(1);
    });
  });

  it('counts a draft as neither ready nor missing', async () => {
    await inSnapshot(async (tx) => {
      const repository = createAdminProductsRepository(tx);

      const before = await repository.summary();
      await make(tx, 'justadraft', 'draft', false);
      const after = await repository.summary();

      /* A draft with no file is work in progress, not a fault. Counting
         it as missing would make the alarming number permanently wrong. */
      expect(after.missingFile).toBe(before.missingFile);
      expect(after.readyToDeliver).toBe(before.readyToDeliver);
      expect(after.draft).toBe(before.draft + 1);
      expect(after.onSale).toBe(before.onSale);
    });
  });

  it('takes the price range from published products only', async () => {
    await inSnapshot(async (tx) => {
      const repository = createAdminProductsRepository(tx);

      /*
       * A draft priced at $1 would otherwise drag the shop's advertised
       * range down to something no customer can actually buy.
       */
      await make(tx, 'cheapdraft', 'draft', true, 100);
      await make(tx, 'live', 'published', true, 2900);

      const summary = await repository.summary();

      expect(summary.minCents).not.toBe(100);
      expect(summary.maxCents).toBeGreaterThanOrEqual(2900);
    });
  });

  it('survives a shop with nothing in it', async () => {
    await inSnapshot(async (tx) => {
      /* FK order, innermost first. Prices are referenced by order
         items, which are referenced by orders.

         product_bonuses comes before products for a second reason: a
         workbook given away free with another is referenced with ON
         DELETE RESTRICT, deliberately, so that archiving it fails
         loudly rather than quietly emptying somebody's bonus list.
         Left in place here, "delete every product" would succeed or
         fail depending on whether Postgres happened to process the
         cascade or the restrict first. */
      await tx.delete(productBonuses);
      await tx.delete(entitlements);
      await tx.delete(orderItems);
      await tx.delete(orders);
      await tx.delete(prices);
      await tx.delete(productVersions);
      await tx.delete(products);

      const summary = await createAdminProductsRepository(tx).summary();

      expect(summary.total).toBe(0);
      expect(summary.onSale).toBe(0);
      expect(summary.missingFile).toBe(0);
      /* null, not 0: "no products" and "everything is free" are
         different facts, and the header renders them differently. */
      expect(summary.minCents).toBeNull();
      expect(summary.maxCents).toBeNull();
    });
  });
});
