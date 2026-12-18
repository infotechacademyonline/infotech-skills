/**
 * review-counts.integration.test.ts
 * The four figures above the moderation queue, against real PostgreSQL.
 *
 * The one that matters is the store rating. It is an average taken over
 * PUBLISHED reviews only, and the filter is what stops a review nobody
 * has read from moving the number a shopper sees on the product page.
 * Get that filter wrong and the shop publishes by accident - quietly,
 * and in a way no screen reports.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { productReviews, products, users } from '@/db/schema';
import { createReviewsRepository } from './reviews.repository';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-rvc-';

class Rollback extends Error {}

describeIfDb('the review counts - against real Postgres', () => {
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

  async function review(
    tx: Db,
    tag: string,
    rating: number,
    status: 'pending' | 'published' | 'rejected',
  ): Promise<void> {
    const [user] = await tx
      .insert(users)
      .values({
        name: `${PREFIX}${tag}`,
        email: `${PREFIX}${tag}@example.test`,
        emailVerified: true,
      })
      .returning({ id: users.id });

    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        status: 'published',
      })
      .returning({ id: products.id });

    await tx.insert(productReviews).values({
      userId: (user as { id: string }).id,
      productId: (product as { id: string }).id,
      rating,
      body: `${PREFIX}${tag} body`,
      status,
    });
  }

  it('sorts reviews into waiting, approved and hidden', async () => {
    await inSnapshot(async (tx) => {
      const repo = createReviewsRepository(tx);
      const before = await repo.counts();

      await review(tx, 'w', 5, 'pending');
      await review(tx, 'a', 4, 'published');
      await review(tx, 'h', 1, 'rejected');

      const after = await repo.counts();

      expect(after.waiting).toBe(before.waiting + 1);
      expect(after.approved).toBe(before.approved + 1);
      expect(after.hidden).toBe(before.hidden + 1);
    });
  });

  it('leaves a pending review out of the store rating', async () => {
    await inSnapshot(async (tx) => {
      const repo = createReviewsRepository(tx);

      await review(tx, 'pub', 4, 'published');
      const withPublishedOnly = await repo.counts();

      await review(tx, 'pend', 1, 'pending');
      const withPendingToo = await repo.counts();

      /*
       * A one-star review nobody has read must not drag the number on
       * the product page down. If this ever moves, the shop is
       * publishing reviews by the back door.
       */
      expect(withPendingToo.averageRating).toBe(
        withPublishedOnly.averageRating,
      );
    });
  });

  it('leaves a hidden review out of the store rating', async () => {
    await inSnapshot(async (tx) => {
      const repo = createReviewsRepository(tx);

      await review(tx, 'keep', 4, 'published');
      const before = await repo.counts();

      await review(tx, 'hide', 1, 'rejected');
      const after = await repo.counts();

      /* Hiding a review has to actually remove its weight, or hiding
         it achieves nothing a shopper can see. */
      expect(after.averageRating).toBe(before.averageRating);
    });
  });

  it('averages the published ones', async () => {
    await inSnapshot(async (tx) => {
      /* Clear the table inside the snapshot so the average is this
         test's own and not the shop's. The rollback puts it back. */
      await tx.delete(productReviews);

      await review(tx, 'avg-a', 5, 'published');
      await review(tx, 'avg-b', 3, 'published');

      const counts = await createReviewsRepository(tx).counts();

      expect(counts.averageRating).toBeCloseTo(4, 5);
    });
  });

  it('says there is no rating yet rather than reporting zero', async () => {
    await inSnapshot(async (tx) => {
      await tx.delete(productReviews);

      const counts = await createReviewsRepository(tx).counts();

      /*
       * null and 0 are opposite facts: "nobody has rated this" against
       * "everybody rated it nothing". The card renders them
       * differently, so the query must not conflate them.
       */
      expect(counts.averageRating).toBeNull();
      expect(counts.approved).toBe(0);
    });
  });
});
