'use server';

/**
 * workbook-actions.ts
 * Creating a workbook from the New workbook screen.
 * Called by: src/features/admin/components/new-workbook-form.tsx.
 *
 * Its own file rather than another entry in actions.ts, which is already
 * long and covers entitlements, refunds, roles and the catalogue. This
 * screen is one job with one action, and the validation below is most of
 * the file.
 */

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { audit } from '@/features/audit/server';
import type { AdminFormState } from './actions';
import { requireEditor } from './server/guard';
import { createAdminProductsRepository } from './server/products';

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Money in cents, from the start.
 *
 * 29.1 * 100 is 2909.999… in binary floating point. Rounding after the
 * multiply is the difference between charging $29.10 and $29.09, which
 * is the sort of bug that is only ever found by a buyer.
 *
 * Returns null for an empty box and NaN for something that is not a
 * number, because those are different answers: one is "no price", the
 * other is "that is not a price".
 */
function cents(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, '').trim();
  if (cleaned === '') return null;
  return Math.round(Number(cleaned) * 100);
}

/**
 * Create a workbook as a draft.
 *
 * Why not saveProductAction: that one backs the small editor on the
 * product page and reads the eight fields it shows. A form posted from
 * this screen carries the track, the description and the delivery rules
 * as well, and reusing that action would have quietly dropped them.
 *
 * Always a draft, even when staff pressed Publish. Publishing then runs
 * the normal publish path, so it goes through the same checks and leaves
 * the same audit entry as publishing from anywhere else. A second route
 * into 'published' is a second route to keep in step, and it would not
 * have been kept in step.
 */
export async function createWorkbookAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireEditor();

  const title = text(formData.get('title'));
  const slug = text(formData.get('slug'))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const subtitle = text(formData.get('subtitle')) || null;
  const descriptionMd = text(formData.get('descriptionMd')) || null;
  const trackId = text(formData.get('trackId')) || null;

  const typeValue = text(formData.get('type'));
  const type = ['pdf', 'bundle', 'video_course', 'file_pack'].includes(
    typeValue,
  )
    ? (typeValue as 'pdf' | 'bundle' | 'video_course' | 'file_pack')
    : null;

  const levelValue = text(formData.get('level'));
  const level = [
    'beginner',
    'beginner_intermediate',
    'intermediate',
    'all_levels',
  ].includes(levelValue)
    ? (levelValue as
        | 'beginner'
        | 'beginner_intermediate'
        | 'intermediate'
        | 'all_levels')
    : null;

  const isFree = formData.get('isFree') === 'on';
  const membersIncluded = formData.get('membersIncluded') === 'on';
  const includesAnswerSheet = formData.get('includesAnswerSheet') === 'on';
  const stampDownloads = formData.get('stampDownloads') === 'on';

  const amountCents = isFree ? null : cents(text(formData.get('amount')));
  const compareAtCents = isFree
    ? null
    : cents(text(formData.get('compareAtAmount')));

  const limitRaw = text(formData.get('downloadLimit'));
  const downloadLimit = limitRaw === '' ? null : Number(limitRaw);

  if (!title) return { error: 'Give the workbook a title.' };
  if (!slug) return { error: 'The web address cannot be empty.' };
  if (!type) return { error: 'Choose a format.' };
  if (!level) return { error: 'Pick a level.' };

  if (!isFree && (amountCents === null || !Number.isFinite(amountCents)))
    return { error: 'Set a price, or tick "Make it free".' };
  if (amountCents !== null && amountCents < 0)
    return { error: 'A price cannot be negative.' };
  if (compareAtCents !== null && !Number.isFinite(compareAtCents))
    return { error: 'The was-price is not a number.' };

  /*
   * A was-price at or below the price is a strike-through claiming a
   * discount nobody is getting. Refused here, where the message can say
   * why, rather than by a check constraint that would only manage
   * "violates check constraint prices_compare_at".
   */
  if (
    compareAtCents !== null &&
    amountCents !== null &&
    compareAtCents <= amountCents
  )
    return { error: 'The was-price has to be higher than the price.' };

  if (
    downloadLimit !== null &&
    (!Number.isInteger(downloadLimit) || downloadLimit < 1)
  )
    return {
      error: 'Downloads per purchase has to be a whole number, 1 or more.',
    };

  const db = getDb();
  const repository = createAdminProductsRepository(db);

  try {
    const product = await repository.createWorkbook({
      title,
      slug,
      type,
      subtitle,
      descriptionMd,
      level,
      trackId,
      isFree,
      membersIncluded,
      includesAnswerSheet,
      amountCents,
      compareAtCents,
      downloadLimit,
      stampDownloads,
    });

    await audit(db).record({
      actor: { id: staff.id, email: staff.email, role: staff.role },
      action: 'product.created',
      subject: { type: 'product', id: product.id },
      summary: `Created ${title} as a draft`,
      details: { productSlug: product.slug },
    });

    revalidatePath('/admin/products');
    return {
      done: `${title} was created as a draft.`,
      redirect: `/admin/products/${product.slug}`,
    } as AdminFormState & { redirect: string };
  } catch (error) {
    return {
      error:
        error instanceof Error && error.message.includes('unique')
          ? 'That web address is already taken by another workbook.'
          : 'Could not create this workbook.',
    };
  }
}
