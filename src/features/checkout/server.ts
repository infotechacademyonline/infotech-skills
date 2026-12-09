/**
 * server.ts
 * The checkout feature's server-side public surface.
 * Called by: checkout.actions.ts, and the Buy button's server-rendered parent.
 *
 * Blueprint section 14: a feature is reached through its barrel. Callers
 * write `checkout()` and `paymentsAreConfigured()` and stay unaffected when
 * the gateway below is replaced, or a second provider appears beside it.
 */
import 'server-only';
import { orders } from '@/features/orders/server';
import { env } from '@/lib/env';
import { createCheckoutService } from './server/checkout.service';
import { getStripe, stripeIsConfigured } from './server/stripe';
import { createStripeGateway } from './server/stripe.gateway';

let cached: ReturnType<typeof createCheckoutService> | undefined;

/** The checkout service, wired to Stripe and to the orders ledger. */
export function checkout() {
  cached ??= createCheckoutService({
    gateway: createStripeGateway(getStripe),
    orders: orders(),
    /*
     * Stripe needs ABSOLUTE urls to redirect back to, so this cannot be a
     * relative '/checkout/success'. `NEXT_PUBLIC_SITE_URL` is required by
     * env.schema.ts in every environment, so there is no fallback branch
     * here to get wrong - and a trailing slash is stripped because the
     * service concatenates paths onto it.
     */
    baseUrl: env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, ''),
    isConfigured: stripeIsConfigured,
  });
  return cached;
}

/**
 * Should this site offer to take a payment?
 *
 * Re-exported through the barrel so that pages and components never import
 * the Stripe file itself. That matters more than it looks: `stripe.ts`
 * carries `import 'server-only'`, and a page that imported it to ask this
 * question would be one careless `'use client'` away from a build error.
 */
export function paymentsAreConfigured(): boolean {
  return stripeIsConfigured();
}

export type { StartedCheckout } from './server/checkout.service';
export { CheckoutError } from './server/checkout.service';
