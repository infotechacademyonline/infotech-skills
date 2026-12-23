/**
 * update-details.integration.test.ts
 * The Details form's save, against real PostgreSQL.
 *
 * Two things here are worth a real database. The track lives in a join
 * table that allows several rows per product, and the form shows one -
 * so "change the track" has to mean "replace the one you were looking
 * at", not "delete them all", and only a real join table shows the
 * difference.
 *
 * The second is quieter and caused a live bug. The Details card used to
 * carry the price, and Pricing & access now owns it. In a FormData an
 * absent field is indistinguishable from an empty one, and this action
 * read an empty amount as "free" - so once the field was removed from
 * the markup, saving a title would have deactivated the workbook's
 * price. These assertions are what stop that coming back.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { prices, products, productTracks, tracks } from '@/db/schema';
import { createAdminProductsRepository } from './products';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-det-';

class Rollback extends Error {}

describeIfDb('saving a workbook’s details - against real Postgres', () => {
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

  /** Two tracks with a known ordering, so "the first" is not a guess. */
  async function makeTracks(tx: Db): Promise<{ a: string; b: string }> {
    const [a] = await tx
      .insert(tracks)
      .values({
        slug: `${PREFIX}alpha`,
        name: `${PREFIX}Alpha`,
        icon: 'shield',
        colourToken: 'track-data',
        sortOrder: 1,
      })
      .returning({ id: tracks.id });
    const [b] = await tx
      .insert(tracks)
      .values({
        slug: `${PREFIX}beta`,
        name: `${PREFIX}Beta`,
        icon: 'cloud',
        colourToken: 'track-cloud',
        sortOrder: 2,
      })
      .returning({ id: tracks.id });
    return { a: (a as { id: string }).id, b: (b as { id: string }).id };
  }

  async function makeProduct(tx: Db, tag: string): Promise<string> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        type: 'pdf',
        status: 'published',
      })
      .returning({ id: products.id });
    return (product as { id: string }).id;
  }

  const base = {
    title: `${PREFIX}renamed`,
    slug: `${PREFIX}renamed`,
    subtitle: null,
    level: 'intermediate' as const,
  };

  const trackIdsOf = async (tx: Db, productId: string) =>
    (
      await tx
        .select({ trackId: productTracks.trackId })
        .from(productTracks)
        .where(eq(productTracks.productId, productId))
    ).map((row) => row.trackId);

  describe('the track', () => {
    it('attaches one when the workbook had none', async () => {
      await inSnapshot(async (tx) => {
        const { a } = await makeTracks(tx);
        const id = await makeProduct(tx, 'no-track');

        await createAdminProductsRepository(tx).updateDetails(id, {
          ...base,
          trackId: a,
        });

        expect(await trackIdsOf(tx, id)).toEqual([a]);
      });
    });

    it('replaces the one the form was showing', async () => {
      await inSnapshot(async (tx) => {
        const { a, b } = await makeTracks(tx);
        const id = await makeProduct(tx, 'swap');
        await tx.insert(productTracks).values({ productId: id, trackId: a });

        await createAdminProductsRepository(tx).updateDetails(id, {
          ...base,
          trackId: b,
        });

        expect(await trackIdsOf(tx, id)).toEqual([b]);
      });
    });

    /*
     * The join table allows several tracks and the storefront reads them
     * all, so a form that shows one must not delete the rest.
     */
    it('leaves a second track attached', async () => {
      await inSnapshot(async (tx) => {
        const { a, b } = await makeTracks(tx);
        const id = await makeProduct(tx, 'two-tracks');
        await tx.insert(productTracks).values([
          { productId: id, trackId: a },
          { productId: id, trackId: b },
        ]);

        /* `a` sorts first, so that is the row the form displayed. */
        await createAdminProductsRepository(tx).updateDetails(id, {
          ...base,
          trackId: null,
        });

        expect(await trackIdsOf(tx, id)).toEqual([b]);
      });
    });

    it('detaches when null is chosen', async () => {
      await inSnapshot(async (tx) => {
        const { a } = await makeTracks(tx);
        const id = await makeProduct(tx, 'detach');
        await tx.insert(productTracks).values({ productId: id, trackId: a });

        await createAdminProductsRepository(tx).updateDetails(id, {
          ...base,
          trackId: null,
        });

        expect(await trackIdsOf(tx, id)).toEqual([]);
      });
    });

    it('leaves the track alone when the form did not send one', async () => {
      await inSnapshot(async (tx) => {
        const { a } = await makeTracks(tx);
        const id = await makeProduct(tx, 'untouched');
        await tx.insert(productTracks).values({ productId: id, trackId: a });

        await createAdminProductsRepository(tx).updateDetails(id, base);

        expect(await trackIdsOf(tx, id)).toEqual([a]);
      });
    });

    it('does not duplicate a track that is already attached', async () => {
      await inSnapshot(async (tx) => {
        const { a, b } = await makeTracks(tx);
        const id = await makeProduct(tx, 'dupe');
        await tx.insert(productTracks).values([
          { productId: id, trackId: a },
          { productId: id, trackId: b },
        ]);

        /* Choosing the one already attached as the SECOND track. */
        await createAdminProductsRepository(tx).updateDetails(id, {
          ...base,
          trackId: b,
        });

        expect(await trackIdsOf(tx, id)).toEqual([b]);
      });
    });
  });

  describe('the price it no longer edits', () => {
    const activePrices = async (tx: Db, productId: string) =>
      tx
        .select({ amountCents: prices.amountCents })
        .from(prices)
        .where(and(eq(prices.productId, productId), eq(prices.active, true)));

    /*
     * The regression. Saving a title must not touch money.
     */
    it('leaves an active price alone when no pricing fields are sent', async () => {
      await inSnapshot(async (tx) => {
        const id = await makeProduct(tx, 'keep-price');
        await tx.insert(prices).values({
          productId: id,
          amountCents: 2900,
          currency: 'USD',
          active: true,
        });

        await createAdminProductsRepository(tx).updateDetails(id, base);

        const live = await activePrices(tx, id);
        expect(live).toHaveLength(1);
        expect(live.at(0)?.amountCents).toBe(2900);
      });
    });

    it('still takes the price down when the caller does mean free', async () => {
      await inSnapshot(async (tx) => {
        const id = await makeProduct(tx, 'make-free');
        await tx.insert(prices).values({
          productId: id,
          amountCents: 2900,
          currency: 'USD',
          active: true,
        });

        await createAdminProductsRepository(tx).updateDetails(id, {
          ...base,
          isFree: true,
          amountCents: null,
        });

        expect(await activePrices(tx, id)).toHaveLength(0);
      });
    });
  });

  it('leaves the format alone when the form does not carry it', async () => {
    await inSnapshot(async (tx) => {
      const id = await makeProduct(tx, 'keep-format');

      await createAdminProductsRepository(tx).updateDetails(id, base);

      const [row] = await tx
        .select({ type: products.type })
        .from(products)
        .where(eq(products.id, id));
      expect(row?.type).toBe('pdf');
    });
  });
});
