/**
 * server.ts
 * The webhooks feature's server-side public surface.
 * Called by: the /api/webhooks/stripe route handler.
 */
import 'server-only';
import { getDb } from '@/db';
import {
  getStripe,
  stripeIsConfigured,
} from '@/features/checkout/server/stripe';
import { entitlements } from '@/features/entitlements/server';
import { orders } from '@/features/orders/server';
import { createSubscriptionsRepository } from '@/features/subscriptions/server/subscriptions.repository';
import { env } from '@/lib/env';
import { createStripeVerifier } from './server/stripe-verifier';
import { createWebhookEventsRepository } from './server/webhook-events.repository';
import { createWebhooksService } from './server/webhooks.service';

let cached: ReturnType<typeof createWebhooksService> | undefined;

/** The webhooks service, wired to the ledger and the paywall. */
export function webhooks() {
  cached ??= createWebhooksService({
    events: createWebhookEventsRepository(getDb()),
    orders: orders(),
    entitlements: entitlements(),
    subscriptions: createSubscriptionsRepository(getDb()),
  });
  return cached;
}

/**
 * Can this process accept a Stripe webhook?
 *
 * Both halves are required and both are checked. The secret alone is
 * useless without a client to verify with, and a client alone cannot
 * check a signature - so an endpoint answering "ready" on half a pair
 * would accept deliveries it could never validate.
 */
export function webhooksAreConfigured(): boolean {
  return stripeIsConfigured() && Boolean(env.STRIPE_WEBHOOK_SECRET);
}

/** The signature verifier. Throws if called when unconfigured. */
export function stripeVerifier() {
  const secret = env.STRIPE_WEBHOOK_SECRET;

  if (!secret) {
    throw new Error(
      'STRIPE_WEBHOOK_SECRET is not set, so Stripe events cannot be verified. ' +
        'Call webhooksAreConfigured() before reaching for the verifier.',
    );
  }

  return createStripeVerifier(getStripe, secret);
}

export { SignatureError } from './server/stripe-events.port';
export type { WebhookOutcome } from './server/webhooks.service';
