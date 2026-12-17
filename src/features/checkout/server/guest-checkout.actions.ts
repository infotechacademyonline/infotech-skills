'use server';

/**
 * guest-checkout.actions.ts
 * Starts a multi-product checkout from the browser cart.
 *
 * The email is the only new guest field. Product ids are claims, never
 * prices; checkout re-reads every active price before it creates the order.
 */
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getCurrentUser } from '@/features/auth/server/session';
import { OrderError } from '@/features/orders/server';
import type { CheckoutFormState } from '../index';
import { checkout } from '../server';
import { CheckoutError } from './checkout.service';
import { findOrCreateCheckoutUser } from './guest';

const emailSchema = z.string().trim().toLowerCase().email().max(254);

const MESSAGES: Record<string, string> = {
  'ISK-CHK-400': 'Add at least one product to your cart.',
  'ISK-CHK-503': 'Card payments are not available on this site yet.',
  'ISK-ORD-404':
    'One of the products is no longer available. Refresh your cart and try again.',
  'ISK-ORD-422': 'We cannot take payment in that currency yet.',
};

const FALLBACK = 'We could not start checkout. Please try again.';

function productIds(formData: FormData): string[] {
  return [
    ...new Set(
      formData
        .getAll('productId')
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
}

export async function startGuestCheckoutAction(
  _previous: CheckoutFormState,
  formData: FormData,
): Promise<CheckoutFormState> {
  const ids = productIds(formData);
  if (ids.length === 0)
    return { error: 'Add at least one product to your cart.' };

  const current = await getCurrentUser();
  const rawEmail = formData.get('email');
  const parsedEmail =
    typeof rawEmail === 'string' ? emailSchema.safeParse(rawEmail) : null;
  const guestEmail = parsedEmail?.success ? parsedEmail.data : null;

  if (!current && !guestEmail) {
    return { error: 'Enter a valid email address to continue.' };
  }

  const account = current
    ? { id: current.id, email: current.email }
    : await findOrCreateCheckoutUser(guestEmail as string);

  let url: string;
  try {
    url = (
      await checkout().start({
        userId: account.id,
        email: account.email,
        productIds: ids,
      })
    ).url;
  } catch (error) {
    if (error instanceof CheckoutError || error instanceof OrderError) {
      return { error: MESSAGES[error.code] ?? FALLBACK };
    }
    throw error;
  }

  redirect(url);
}
