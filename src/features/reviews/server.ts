import 'server-only';

import { getDb } from '@/db';
import { createReviewsRepository } from './server/reviews.repository';

let cached: ReturnType<typeof createReviewsRepository> | undefined;

export function reviews() {
  cached ??= createReviewsRepository(getDb());
  return cached;
}

export type { ProductReviewRow } from '@/db/schema/customer-feedback';
