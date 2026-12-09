'use server';

/**
 * checkout.actions.ts
 * The one thing a visitor can DO to start a purchase.
 * Called by: the <form action={...}> in buy-button.tsx.
 *
 * Every export in a 'use server' file is a public POST endpoint
 * ----------------------------------------------------------------
 * The same rule that governs sessions.actions.ts, and it bites harder
 * here, because this endpoint creates database rows and talks to a payment
 * provider. This project's Next version states it plainly (see
 * node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md):
 * "Server Functions are reachable via direct POST requests, not just
 * through your application's UI. Always verify authentication and
 * authorization inside every Server Function."
 *
 * So: `requireUser()` first, and the product id that arrives in the form
 * data is treated as a claim, never as a fact. Nothing about price,
 * currency or product name is read from the request - there is no such
 * parameter to send. The service prices the basket from our own tables,
 * which is the only reason it is safe for this endpoint to be open to the
 * internet at all.
 *
 * Why sign-in is required to buy
 * ------------------------------
 * The schema permits a guest sale: `orders.user_id` is nullable, on
 * purpose. We still require an account in 3.2, because a purchase has to
 * grant an entitlement and an entitlement has to belong to somebody - and
 * "email a download link to an address nobody verified" is a support
 * burden we would rather not open on day one. Guest checkout stays
 * possible later without a migration, which is why the column is nullable
 * now.
 */

import { redirect } from 'next/navigation';
import { requireUser } from '@/features/auth/server/session';
import { OrderError } from '@/features/orders/server';
import type { CheckoutFormState } from '../index';
import { checkout } from '../server';
import { CheckoutError } from './checkout.service';

/**
 * What each refusal says to a customer.
 *
 * Deliberately a lookup rather than passing `error.message` through.
 * Service messages are written for us - "Prices changed while this basket
 * was being prepared" - and some of them describe our own configuration,
 * which a visitor should not be reading. Anything unmapped falls through
 * to a generic line, so a NEW code added upstream cannot start leaking
 * internals just because nobody updated this file.
 */
const MESSAGES: Record<string, string> = {
  'ISK-CHK-400': 'There is nothing in this order to pay for.',
  'ISK-CHK-409':
    'The price changed while we were setting this up. Please try again.',
  'ISK-CHK-503': 'Card payments are not available on this site yet.',
  /* From the orders service, by way of `quote`. */
  'ISK-ORD-404': 'That workbook is not on sale at the moment.',
  'ISK-ORD-422': 'We cannot take payment in that currency.',
};

const FALLBACK = 'We could not start that purchase. Please try again.';

/**
 * Create a pending order and send the customer to the payment page.
 *
 * Shaped for `useActionState`, hence the ignored first argument: React
 * passes the previous state, and this action has no use for it - each
 * attempt is independent.
 */
export async function startCheckoutAction(
  _previous: CheckoutFormState,
  formData: FormData,
): Promise<CheckoutFormState> {
  const productId = formData.get('productId');

  /*
   * `requireUser` redirects when nobody is signed in, and the return path
   * is the shop rather than the product page because this action does not
   * know which page it was called from. A visitor who signs in lands
   * somewhere sensible and clicks Buy again.
   */
  const user = await requireUser('/shop');

  if (typeof productId !== 'string' || productId === '') {
    return { error: FALLBACK };
  }

  /*
   * `url` is assigned inside the try and used after it, because of a trap
   * in Next's `redirect`: it works by THROWING a NEXT_REDIRECT error that
   * the framework catches. Called inside this try block, our own `catch`
   * would swallow it and the customer would sit on the product page
   * looking at a generic failure, having successfully created an order.
   *
   * The docs say so outright (api-reference/functions/redirect): "redirect
   * throws an error so it should be called outside the try block". This is
   * the shape that obeys it - narrow try around the work, redirect after.
   */
  let url: string;

  try {
    const started = await checkout().start({
      userId: user.id,
      email: user.email,
      productIds: [productId],
    });
    url = started.url;
  } catch (error) {
    /*
     * Two error types, one treatment. `CheckoutError` is ours; `OrderError`
     * comes from the orders service when the basket cannot be priced - most
     * often ISK-ORD-404, which is what a product with no active one-time
     * price produces. The free lead magnet is exactly that case, and the
     * Buy button is not supposed to be offered for it at all; this is the
     * backstop for a direct POST.
     */
    if (error instanceof CheckoutError || error instanceof OrderError) {
      return { error: MESSAGES[error.code] ?? FALLBACK };
    }

    /*
     * Anything else - Stripe unreachable, a bug, the database gone - is
     * rethrown rather than flattened into a polite sentence. It belongs in
     * the logs and in the error boundary, not hidden under "please try
     * again", which would leave us with unexplained pending orders and no
     * record of why.
     */
    throw error;
  }

  redirect(url);
}
