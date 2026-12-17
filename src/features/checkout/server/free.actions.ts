'use server';

/**
 * free.actions.ts
 * Claims a published free product for a signed-in customer.
 *
 * Free products are not sent through Stripe: they have no price row and
 * therefore cannot create a paid order. They still need the same entitlement
 * and protected download path as a purchase. A guest email creates the
 * customer record; the existing magic-link flow turns it into a library.
 */
import { redirect } from 'next/navigation';
import { audit } from '@/features/audit/server';
import { getCurrentUser } from '@/features/auth/server/session';
import { catalog } from '@/features/catalog/server';
import { downloadsAreConfigured } from '@/features/downloads/server';
import { entitlements } from '@/features/entitlements/server';
import type { CheckoutFormState } from '../index';
import { findOrCreateCheckoutUser } from './guest';

const FALLBACK = 'We could not prepare that free download. Please try again.';

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Claim a free product, then start the same signed download as a purchase. */
export async function claimFreeProductAction(
  _previous: CheckoutFormState,
  formData: FormData,
): Promise<CheckoutFormState> {
  const slug = text(formData.get('slug'));

  if (slug === '') {
    return { error: FALLBACK };
  }

  const current = await getCurrentUser();
  const rawEmail = formData.get('email');
  const email =
    typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

  if (!current && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Enter a valid email address to claim this free product.' };
  }

  const user = current ?? (await findOrCreateCheckoutUser(email));
  const product = await catalog().getProductPage(slug);

  if (!product?.isFree) {
    return { error: 'That free product is not available.' };
  }

  if (product.pageCount === null) {
    return {
      error:
        'This free product is not ready for download yet. Please try again later.',
    };
  }

  if (!downloadsAreConfigured()) {
    return {
      error: 'Downloads are not available right now. Please try again later.',
    };
  }

  await entitlements().grant({
    userId: user.id,
    productId: product.id,
    access: 'download',
    source: 'manual',
  });

  await audit().record({
    actor: { id: user.id, email: user.email, role: user.role },
    action: 'entitlement.granted',
    subject: { type: 'user', id: user.id },
    summary: `Claimed free product ${product.title}`,
    details: {
      productSlug: product.slug,
      productTitle: product.title,
      access: 'download',
      source: 'free_claim',
    },
  });

  if (current) {
    redirect(`/api/download/${encodeURIComponent(product.slug)}`);
  }

  redirect(
    `/sign-in?returnTo=${encodeURIComponent('/profile/library')}&claim=free`,
  );
}
