import 'server-only';

/**
 * stripe.ts
 * The one place that constructs a Stripe client.
 * Called by: stripe.gateway.ts, and (from 3.3) the webhook route.
 *
 * Why this file exists at all
 * ---------------------------
 * `new Stripe(key)` is one line, so a file holding one line needs a reason.
 * The reason is that there are three decisions wrapped around that line -
 * whether we are configured, which API version we speak, and how often to
 * retry - and all three must be the same everywhere. Two call sites each
 * doing `new Stripe(...)` is how one half of an application ends up on a
 * different API version from the other, which is the sort of bug that only
 * shows up on the one endpoint whose response shape changed.
 *
 * Dormant without a key, by design
 * --------------------------------
 * `STRIPE_SECRET_KEY` is optional in development and required in production
 * (env.schema.ts, and `assertEnvInvariants`). That is not an oversight: it
 * means a developer can clone this repository, run it, browse the shop and
 * read the code without opening a Stripe account. The site has to behave
 * sensibly in that state rather than crash, which is exactly the treatment
 * Google sign-in already gets - see `googleIsConfigured` in
 * features/auth/server/auth.ts. This file is the same pattern for payments:
 * ask `stripeIsConfigured()` before offering checkout, and the question has
 * one answer rather than one per caller.
 */
import Stripe from 'stripe';
import { env } from '@/lib/env';

/**
 * Can this process take a payment?
 *
 * Checked by the Buy button (should it be offered?) and by the checkout
 * service (is this call even possible?). Those are different questions
 * asked by different layers, and both are allowed to ask: a button with no
 * gateway behind it is a dead end, and a gateway with no button is merely
 * unused. The asymmetry is the same one documented on `googleIsConfigured`,
 * and the same reasoning applies - a guard that trusts a check made in
 * another file breaks silently the day that file moves.
 */
export function stripeIsConfigured(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY);
}

let client: Stripe | undefined;

/**
 * The Stripe client, built once per process.
 *
 * Throws when unconfigured rather than returning null. A null would push
 * the same `if (!stripe) ...` branch into every caller, and the one caller
 * that forgot would fail with "cannot read properties of null" somewhere
 * deep inside a payment flow. `stripeIsConfigured()` is the question;
 * this is the answer for code that has already asked it.
 */
export function getStripe(): Stripe {
  const key = env.STRIPE_SECRET_KEY;

  if (!key) {
    throw new Error(
      'STRIPE_SECRET_KEY is not set, so this process cannot take payments. ' +
        'Call stripeIsConfigured() before reaching for the gateway.',
    );
  }

  client ??= new Stripe(key, {
    /*
     * Pinned, and pinned ON PURPOSE to a literal rather than left out.
     *
     * Stripe's types declare this as `LatestApiVersion`, which is a type
     * alias for exactly one string - the version this SDK was generated
     * against (node_modules/stripe/esm/apiVersion.d.ts). So the day someone
     * runs `pnpm up stripe` across a version boundary, this line stops
     * compiling.
     *
     * That is the point. An API version decides the SHAPE of every object
     * Stripe sends us. Left out, it moves silently with the dependency and
     * we find out from a customer. Written down, the upgrade becomes a
     * build failure that says "read the changelog" - which is the cheapest
     * possible moment to learn that something changed.
     */
    apiVersion: '2026-11-18.endive',

    /*
     * Retry network-level failures twice before giving up.
     *
     * Safe because the SDK sends an idempotency key on every retry, so a
     * request that actually reached Stripe is not performed twice - Stripe
     * replays the first response instead. Without this, a dropped TCP
     * connection on an otherwise healthy request becomes a failed checkout.
     */
    maxNetworkRetries: 2,

    /*
     * 20s. Long enough for a slow-but-working Stripe, short enough that a
     * hung connection does not hold a server render open until the platform
     * kills it. Stripe's own default is 80s, which is far longer than any
     * page should wait.
     */
    timeout: 20_000,

    /* Adds "TypeScript" to the user agent; helps Stripe's support reproduce. */
    typescript: true,
  });

  return client;
}

/** Test seam: forget the cached client so a new key takes effect. */
export function resetStripeForTests(): void {
  client = undefined;
}
