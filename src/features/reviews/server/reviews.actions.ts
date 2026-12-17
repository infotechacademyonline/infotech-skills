'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/features/auth/server/session';
import { entitlements } from '@/features/entitlements/server';
import { reviews } from '../server';

export interface ReviewFormState {
  error?: string;
  done?: string;
}

function text(formData: FormData, key: string): string {
  const raw = formData.get(key);
  return typeof raw === 'string' ? raw.trim() : '';
}

export async function submitReviewAction(
  _previous: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> {
  const user = await requireUser('/profile');
  const slug = text(formData, 'slug');
  const productId = text(formData, 'productId');
  const body = text(formData, 'body');
  const title = text(formData, 'title');
  const ratingValue = text(formData, 'rating');
  const rating = Number(ratingValue);

  if (!slug || !productId || !body) {
    return { error: 'Add a short review before submitting.' };
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { error: 'Choose a rating from 1 to 5.' };
  }
  if (body.length > 2000 || title.length > 120) {
    return {
      error: 'Keep the title under 120 characters and review under 2,000.',
    };
  }

  const product = await reviews().findProductBySlug(slug);
  if (!product || product.id !== productId) {
    return { error: 'That product is not available for review.' };
  }

  const owned = await entitlements().listForUser(user.id);
  if (!owned.some((item) => item.productId === productId)) {
    return { error: 'Buy or claim this product before leaving feedback.' };
  }

  await reviews().savePending({
    userId: user.id,
    productId,
    rating,
    title: title || null,
    body,
  });
  revalidatePath(`/products/${slug}`);

  return { done: 'Thanks — your review is queued for moderation.' };
}
