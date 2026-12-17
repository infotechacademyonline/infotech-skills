'use client';

/**
 * buy-button.tsx
 * The control that starts a purchase, in whichever state it is honest in.
 * Called by: the buy panel on the product page.
 *
 * Three states, and the reason they are three
 * -------------------------------------------
 * The button this replaced was permanently disabled with "Checkout opens
 * soon" beside it, and the comment above it had the right instinct: "a dead
 * button is a bug report waiting to happen". The same instinct applies now
 * that checkout exists, because there are still two situations where it
 * cannot run:
 *
 *   free        No price row, so there is nothing to charge. Sending this
 *               to Stripe would produce ISK-ORD-404 from the pricing
 *               layer - correctly, but after a pointless round trip and in
 *               front of a confused customer. The free workbook is a lead
 *               magnet; it needs email capture and the reader, which are
 *               phase 4.
 *
 *   unconfigured  No STRIPE_SECRET_KEY on this server. True for anyone who
 *               has cloned the repository and not opened a Stripe account,
 *               which must stay a supported way to run this site.
 *
 *   ready       A price, and a configured gateway.
 *
 * Deciding this on the server and passing a flag down - rather than having
 * the browser ask - keeps the product page cacheable and keeps the secret
 * key's existence from being something the client has to find out about.
 */

import { useActionState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import type { CheckoutFormState } from '../index';
import { startCheckoutAction } from '../server/checkout.actions';
import { claimFreeProductAction } from '../server/free.actions';

const EMPTY: CheckoutFormState = {};

export interface BuyButtonProps {
  productId: string;
  productSlug: string;
  /** No active one-time price: free, or not for sale on its own. */
  isFree: boolean;
  /** Whether this server can take a card at all. */
  paymentsEnabled: boolean;
}

export function BuyButton({
  productId,
  productSlug,
  isFree,
  paymentsEnabled,
}: BuyButtonProps) {
  const [state, formAction, isPending] = useActionState(
    startCheckoutAction,
    EMPTY,
  );
  const [freeState, freeFormAction, isClaimingFree] = useActionState(
    claimFreeProductAction,
    EMPTY,
  );

  if (isFree) {
    return (
      <form action={freeFormAction} className="flex flex-col gap-2">
        <input type="hidden" name="slug" value={productSlug} />
        <label className="text-fg text-sm">
          Email for your free copy
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            className="border-border-default bg-bg text-fg mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
          />
        </label>
        <button
          type="submit"
          className={buttonClasses('primary', 'lg', 'w-full', 'pill')}
          disabled={isClaimingFree}
        >
          {isClaimingFree ? 'Preparing your free copy…' : 'Get it free'}
        </button>
        {freeState.error ? (
          <p role="alert" className="text-danger text-center text-xs">
            {freeState.error}
          </p>
        ) : (
          <p className="text-fg-subtle text-center text-xs">
            We will use this email to connect the free copy to your library.
          </p>
        )}
      </form>
    );
  }

  if (!paymentsEnabled) {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          className={buttonClasses('primary', 'lg', 'w-full', 'pill')}
          disabled
        >
          Buy now
        </button>
        <p className="text-fg-subtle text-center text-xs">
          Card payments are not set up on this site yet.
        </p>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      data-testid="checkout-buy-form"
      className="flex flex-col gap-2"
    >
      {/*
        The only field. There is deliberately no price, currency or title
        here: the Server Action reads all of those from our own tables, so
        there is nothing in this form worth tampering with. See the note at
        the top of checkout.actions.ts.
      */}
      <input type="hidden" name="productId" value={productId} />

      <button
        type="submit"
        className={buttonClasses('primary', 'lg', 'w-full', 'pill')}
        /*
         * Disabled while the action runs, which matters more than usual
         * here: each submit writes an order row. The gateway's idempotency
         * key means a double submit cannot produce two Stripe sessions,
         * but it would still produce two pending orders, and a customer
         * watching nothing happen will click again. Both guards earn their
         * place - this one for tidiness, that one for correctness.
         */
        disabled={isPending}
      >
        {isPending ? 'Taking you to checkout…' : 'Buy now'}
      </button>

      {state.error ? (
        /*
         * `role="alert"` so a screen reader announces this when it appears;
         * without it the message is rendered and silently missed by exactly
         * the people who most need telling that the purchase did not start.
         */
        <p role="alert" className="text-danger text-center text-xs">
          {state.error}
        </p>
      ) : (
        <p className="text-fg-subtle text-center text-xs">
          Secure payment by card. You will be redirected to our payment
          provider.
        </p>
      )}
    </form>
  );
}
