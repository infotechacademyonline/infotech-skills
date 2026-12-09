/**
 * stripe.test.ts
 * That this server knows whether it can take a payment.
 *
 * Two behaviours, both cheap to get wrong and both invisible until the
 * wrong moment:
 *
 *   `stripeIsConfigured()` decides whether a Buy button appears at all. If
 *   it answered true on a server with no key, every visitor would get a
 *   button that dies inside a Server Action.
 *
 *   `getStripe()` must THROW rather than hand back something half-built.
 *   The failure mode it prevents is the nastiest kind: a null that travels
 *   several frames before exploding somewhere that mentions neither Stripe
 *   nor configuration.
 *
 * `@/lib/env` is mocked exactly as auth.test.ts mocks it, and for the same
 * reason - the real module validates the whole environment at import time,
 * so a test cannot simply delete one variable from it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let envValues: Record<string, unknown>;

vi.mock('@/lib/env', () => ({
  get env() {
    return envValues;
  },
}));

const BASE_ENV = {
  NODE_ENV: 'test',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
};

/*
 * Imported once at module scope: `getStripe` caches its client in a
 * module-level variable, and `resetStripeForTests` is the seam that clears
 * it. Re-importing per test would give each one a fresh module and quietly
 * stop testing the caching at all.
 */
const { getStripe, resetStripeForTests, stripeIsConfigured } = await import(
  './stripe'
);

beforeEach(() => {
  envValues = { ...BASE_ENV };
  resetStripeForTests();
});

describe('knowing whether payments are configured', () => {
  it('is not configured when no secret key is set', () => {
    expect(stripeIsConfigured()).toBe(false);
  });

  it('is not configured when the key is an empty string', () => {
    /*
     * An empty value is what a half-filled .env file produces, and it is
     * the case a `'STRIPE_SECRET_KEY' in env` check would get wrong.
     */
    envValues.STRIPE_SECRET_KEY = '';

    expect(stripeIsConfigured()).toBe(false);
  });

  it('is configured when a secret key is set', () => {
    envValues.STRIPE_SECRET_KEY = 'sk_test_abc123';

    expect(stripeIsConfigured()).toBe(true);
  });
});

describe('building the Stripe client', () => {
  it('refuses to build one without a key, and says why', () => {
    expect(() => getStripe()).toThrow(/STRIPE_SECRET_KEY/);
  });

  it('builds a client when a key is set', () => {
    envValues.STRIPE_SECRET_KEY = 'sk_test_abc123';

    expect(getStripe()).toBeDefined();
  });

  it('returns the same client on a second call', () => {
    envValues.STRIPE_SECRET_KEY = 'sk_test_abc123';

    /*
     * One client per process, not one per checkout. Each `new Stripe()`
     * builds its own HTTP agent and connection pool, so a factory that
     * forgot to cache would leak sockets under load - a fault that only
     * shows up in production, and only when busy.
     */
    expect(getStripe()).toBe(getStripe());
  });

  it('speaks the API version this SDK was generated against', () => {
    envValues.STRIPE_SECRET_KEY = 'sk_test_abc123';

    /*
     * Pinned on purpose, and asserted so that `pnpm up stripe` cannot move
     * it quietly. Stripe's API version decides the SHAPE of every object
     * the webhook will later parse, so this is the one piece of config
     * here worth a test of its own.
     */
    expect(getStripe().getApiField('version')).toBe('2026-11-18.endive');
  });
});
