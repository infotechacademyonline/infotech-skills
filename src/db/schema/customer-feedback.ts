import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { users } from './auth';
import { products } from './catalog';

export const reviewStatus = pgEnum('review_status', [
  'pending',
  'published',
  'rejected',
]);

export const productReviews = pgTable(
  'product_reviews',
  {
    id: primaryId(),
    userId: fkId('user_id').references(() => users.id, { onDelete: 'cascade' }),
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'cascade',
    }),
    rating: integer('rating').notNull(),
    title: text('title'),
    body: text('body').notNull(),
    status: reviewStatus('status').notNull().default('pending'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('product_reviews_user_product_key').on(t.userId, t.productId),
    index('product_reviews_product_status_idx').on(t.productId, t.status),
    check('product_reviews_rating_range', sql`${t.rating} between 1 and 5`),
  ],
);

export type ProductReviewRow = typeof productReviews.$inferSelect;
