import 'server-only';

import { and, desc, eq } from 'drizzle-orm';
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
