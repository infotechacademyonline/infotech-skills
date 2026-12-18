import 'server-only';

import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { productReviews, products, users } from '@/db/schema';

export function createReviewsRepository(db: Db) {
  return {
    async listPending() {
      return db
        .select({
          id: productReviews.id,
          productId: productReviews.productId,
          productTitle: products.title,
          rating: productReviews.rating,
          title: productReviews.title,
          body: productReviews.body,
          createdAt: productReviews.createdAt,
          authorName: users.name,
          authorEmail: users.email,
        })
        .from(productReviews)
        .innerJoin(products, eq(products.id, productReviews.productId))
        .innerJoin(users, eq(users.id, productReviews.userId))
        .where(eq(productReviews.status, 'pending'))
        .orderBy(desc(productReviews.createdAt));
    },

    /**
     * The four figures above the queue.
     *
     * The store rating counts PUBLISHED reviews only. A pending one has
     * not been read by anybody yet, and letting it move the number on
     * the product page would be publishing it by the back door.
     */
    async counts(): Promise<{
      waiting: number;
      approved: number;
      hidden: number;
      averageRating: number | null;
    }> {
      const [row] = await db
        .select({
          waiting: sql<number>`count(*) filter (where ${productReviews.status} = 'pending')::int`,
          approved: sql<number>`count(*) filter (where ${productReviews.status} = 'published')::int`,
          hidden: sql<number>`count(*) filter (where ${productReviews.status} = 'rejected')::int`,
          averageRating: sql<
            number | null
          >`avg(${productReviews.rating}) filter (
            where ${productReviews.status} = 'published'
          )`,
        })
        .from(productReviews);

      return {
        waiting: row?.waiting ?? 0,
        approved: row?.approved ?? 0,
        hidden: row?.hidden ?? 0,
        /* null, not 0. "No reviews yet" and "rated zero" are opposite
           facts and the card renders them differently. */
        averageRating:
          row?.averageRating === null || row?.averageRating === undefined
            ? null
            : Number(row.averageRating),
      };
    },

    async listPublished(productId: string) {
      return db
        .select({
          id: productReviews.id,
          rating: productReviews.rating,
          title: productReviews.title,
          body: productReviews.body,
          createdAt: productReviews.createdAt,
          authorName: users.name,
        })
        .from(productReviews)
        .innerJoin(users, eq(users.id, productReviews.userId))
        .where(
          and(
            eq(productReviews.productId, productId),
            eq(productReviews.status, 'published'),
          ),
        )
        .orderBy(desc(productReviews.createdAt));
    },

    async findProductBySlug(slug: string) {
      const [product] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.slug, slug), eq(products.status, 'published')))
        .limit(1);
      return product ?? null;
    },

    async savePending(input: {
      userId: string;
      productId: string;
      rating: number;
      title: string | null;
      body: string;
    }) {
      const [row] = await db
        .insert(productReviews)
        .values({ ...input, status: 'pending' })
        .onConflictDoUpdate({
          target: [productReviews.userId, productReviews.productId],
          set: {
            rating: input.rating,
            title: input.title,
            body: input.body,
            status: 'pending',
            updatedAt: new Date(),
          },
        })
        .returning({ id: productReviews.id });
      return row?.id ?? null;
    },

    async setStatus(id: string, status: 'published' | 'rejected') {
      const [row] = await db
        .update(productReviews)
        .set({ status, updatedAt: new Date() })
        .where(
          and(eq(productReviews.id, id), eq(productReviews.status, 'pending')),
        )
        .returning({ id: productReviews.id });
      return row?.id ?? null;
    },
  };
}
