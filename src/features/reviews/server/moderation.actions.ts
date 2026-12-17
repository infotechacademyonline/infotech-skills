'use server';

import { revalidatePath } from 'next/cache';
import { requireEditor } from '@/features/admin/server/guard';
import { reviews } from '../server';

export async function moderateReviewAction(formData: FormData): Promise<void> {
  await requireEditor();
  const id = formData.get('id');
  const status = formData.get('status');
  if (
    typeof id !== 'string' ||
    (status !== 'published' && status !== 'rejected')
  )
    return;
  await reviews().setStatus(id, status);
  revalidatePath('/admin/reviews');
  revalidatePath('/products/[slug]', 'page');
}
