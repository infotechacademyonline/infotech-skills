/**
 * update-commerce.integration.test.ts
 * Editing a workbook's price and limits, against real PostgreSQL.
 *
 * The rule this file exists to hold down is that prices are
 * append-only. A receipt issued last month has to keep meaning what it
 * said, so a price change deactivates the old row and inserts a new
 * one; it never UPDATEs the amount. That is invisible in the admin UI -
 * the form looks like any other edit form - and it is exactly the kind
 * of rule a later refactor "simplifies" away. These assertions are what
 * would stop it.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { prices, products } from '@/db/schema';
import { createAdminProductsRepository } from './products';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-cmr-';

class Rollback extends Error {}

describeIfDb('editing a workbook - against real Postgres', () => {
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
    amountCents: number | null,
  ): Promise<string> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        status: 'published',
        downloadLimit: 3,
      })
      .returning({ id: products.id });

    const productId = (product as { id: string }).id;

    if (amountCents !== null) {
      await tx
        .insert(prices)
        .values({ productId, amountCents, currency: 'USD', active: true });
    }

    return productId;
  }

  async function priceRows(tx: Db, productId: string) {
    return tx
      .select({ amountCents: prices.amountCents, active: prices.active })
      .from(prices)
      .where(eq(prices.productId, productId));
  }

  it('deactivates the old price and writes a new one', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'raise', 2900);

      await createAdminProductsRepository(tx).updateCommerce(productId, {
        amountCents: 3500,
        downloadLimit: 5,
        membersIncluded: true,
      });

      const rows = await priceRows(tx, productId);
      const active = rows.filter((row) => row.active);

      /*
       * Two rows, not one edited row. If this ever reads as a single
       * row at 3500, somebody turned the insert into an UPDATE and
       * every past receipt now quotes a price nobody paid.
       */
      expect(rows).toHaveLength(2);
      expect(active).toHaveLength(1);
      expect(active[0]?.amountCents).toBe(3500);
      expect(rows.some((r) => r.amountCents === 2900 && !r.active)).toBe(true);
    });
  });

  it('leaves exactly one active price after repeated edits', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'thrice', 1000);
      const repo = createAdminProductsRepository(tx);

      for (const amountCents of [2000, 3000, 4000]) {
        await repo.updateCommerce(productId, {
          amountCents,
          downloadLimit: 3,
          membersIncluded: false,
        });
      }

      const rows = await priceRows(tx, productId);

      /* Two active prices is an ambiguous checkout: whichever row the
         query happens to pick is what the customer is charged. */
      expect(rows.filter((row) => row.active)).toHaveLength(1);
      expect(rows.filter((row) => row.active)[0]?.amountCents).toBe(4000);
      expect(rows).toHaveLength(4);
    });
  });

  it('leaves no active price when the workbook is made free', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'free', 2900);

      await createAdminProductsRepository(tx).updateCommerce(productId, {
        amountCents: null,
        downloadLimit: null,
        membersIncluded: true,
      });

      const rows = await priceRows(tx, productId);

      expect(rows.filter((row) => row.active)).toHaveLength(0);
      /* The old row stays, deactivated: past orders point at it. */
      expect(rows).toHaveLength(1);
    });
  });

  it('writes the download limit and membership flag', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'limits', 2900);

      await createAdminProductsRepository(tx).updateCommerce(productId, {
        amountCents: 2900,
        downloadLimit: 7,
        membersIncluded: false,
      });

      const [row] = await tx
        .select({
          downloadLimit: products.downloadLimit,
          membersIncluded: products.membersIncluded,
        })
        .from(products)
        .where(eq(products.id, productId));

      expect(row?.downloadLimit).toBe(7);
      expect(row?.membersIncluded).toBe(false);
    });
  });

  it('writes stamping when the caller passes it', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'stamp-on', 2900);

      await createAdminProductsRepository(tx).updateCommerce(productId, {
        amountCents: 2900,
        downloadLimit: null,
        membersIncluded: true,
        stampDownloads: false,
      });

      const [row] = await tx
        .select({ stampDownloads: products.stampDownloads })
        .from(products)
        .where(eq(products.id, productId));

      expect(row?.stampDownloads).toBe(false);
    });
  });

  /*
   * The guard that stops the catalogue's side panel wiping stamping.
   *
   * That panel edits price, limit and membership, and posts to the same
   * action as the workbook's Details tab - which is the only form that
   * carries a stamping checkbox. In a FormData an unchecked box and a
   * field that was never rendered are the same absence, so reading it as
   * a plain boolean would quietly set stamping to false on every
   * workbook priced from the list. Hence: undefined means leave it.
   */
  it('leaves stamping alone when the caller omits it', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'stamp-keep', 2900);
      const repository = createAdminProductsRepository(tx);

      await repository.updateCommerce(productId, {
        amountCents: 2900,
        downloadLimit: null,
        membersIncluded: true,
        stampDownloads: true,
      });

      /* A save from a form with no stamping field at all. */
      await repository.updateCommerce(productId, {
        amountCents: 3100,
        downloadLimit: 4,
        membersIncluded: true,
      });

      const [row] = await tx
        .select({
          stampDownloads: products.stampDownloads,
          downloadLimit: products.downloadLimit,
        })
        .from(products)
        .where(eq(products.id, productId));

      expect(row?.stampDownloads).toBe(true);
      /* and the fields it DID carry still landed */
      expect(row?.downloadLimit).toBe(4);
    });
  });

  it('accepts an unlimited download allowance', async () => {
    await inSnapshot(async (tx) => {
      const productId = await makeProduct(tx, 'unlimited', 2900);

      await createAdminProductsRepository(tx).updateCommerce(productId, {
        amountCents: 2900,
        downloadLimit: null,
        membersIncluded: true,
      });

      const [row] = await tx
        .select({ downloadLimit: products.downloadLimit })
        .from(products)
        .where(eq(products.id, productId));

      /* null is "no limit", which is a different fact from 0 - and 0
         would lock every buyer out of the file they just paid for. */
      expect(row?.downloadLimit).toBeNull();
    });
  });

  describe('the full details form', () => {
    /** Everything updateDetails needs, with the bits under test named. */
    function details(over: Record<string, unknown> = {}) {
      return {
        title: `${PREFIX}renamed`,
        slug: `${PREFIX}renamed`,
        type: 'pdf' as const,
        subtitle: null,
        level: 'intermediate' as const,
        isFree: false,
        includesAnswerSheet: true,
        amountCents: 3500,
        ...over,
      };
    }

    it('writes the text fields', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'details', 2900);

        await createAdminProductsRepository(tx).updateDetails(
          productId,
          details(),
        );

        const [row] = await tx
          .select({
            title: products.title,
            slug: products.slug,
            level: products.level,
            includesAnswerSheet: products.includesAnswerSheet,
          })
          .from(products)
          .where(eq(products.id, productId));

        expect(row?.title).toBe(`${PREFIX}renamed`);
        expect(row?.slug).toBe(`${PREFIX}renamed`);
        expect(row?.level).toBe('intermediate');
        expect(row?.includesAnswerSheet).toBe(true);
      });
    });

    it('appends a new price here too, rather than editing the old one', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'det-price', 2900);

        await createAdminProductsRepository(tx).updateDetails(
          productId,
          details({ slug: `${PREFIX}det-price-2` }),
        );

        const rows = await priceRows(tx, productId);
        const active = rows.filter((row) => row.active);

        /* The same rule as the commerce form. Two forms write prices,
           so both have to be held to it. */
        expect(rows).toHaveLength(2);
        expect(active).toHaveLength(1);
        expect(active[0]?.amountCents).toBe(3500);
      });
    });

    it('takes the price down when the workbook is marked free', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'det-free', 2900);

        await createAdminProductsRepository(tx).updateDetails(
          productId,
          details({ slug: `${PREFIX}det-free-2`, isFree: true }),
        );

        const rows = await priceRows(tx, productId);

        /*
         * isFree wins over the amount in the box. Otherwise a workbook
         * flagged free keeps an active price and the checkout charges
         * for something the storefront says is free.
         */
        expect(rows.filter((row) => row.active)).toHaveLength(0);
      });
    });

    it('takes the price down when the amount is cleared', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'det-null', 2900);

        await createAdminProductsRepository(tx).updateDetails(
          productId,
          details({ slug: `${PREFIX}det-null-2`, amountCents: null }),
        );

        expect(
          (await priceRows(tx, productId)).filter((row) => row.active),
        ).toHaveLength(0);
      });
    });
  });
});
