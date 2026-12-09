/**
 * webhook.spec.ts
 * That the Stripe webhook refuses anything it cannot authenticate.
 *
 * Written environment-independently on purpose. The endpoint's behaviour
 * differs between development, where no STRIPE_WEBHOOK_SECRET is set and
 * it answers 503, and the production container, where compose supplies a
 * fake one and it answers 400. Pinning either number would pass on one and
 * fail on the other - the mistake that cost this project two red builds in
 * 3.2, made twice before the lesson stuck.
 *
 * So these assert the property that must hold EVERYWHERE and that actually
 * matters: no delivery is ever accepted without a valid signature. The
 * endpoint grants access to paid workbooks, so a 200 here for an
 * unauthenticated POST would mean anyone who guesses the path can help
 * themselves.
 *
 * What this cannot do is prove a GENUINE event is accepted. That needs a
 * real signature, which needs the real secret - Stripe's CLI (`stripe
 * listen --forward-to localhost:3000/api/webhooks/stripe`) is how that is
 * exercised, and it belongs in a manual pass rather than in a suite that
 * must run with no Stripe account.
 */
import { expect, test } from '@playwright/test';

const ENDPOINT = '/api/webhooks/stripe';

/* A syntactically plausible Stripe event, so only the signature is at issue. */
const PAYLOAD = JSON.stringify({
  id: 'evt_e2e_forged',
  type: 'checkout.session.completed',
  data: { object: { id: 'cs_e2e_forged', amount_total: 1, currency: 'usd' } },
});

test.describe('the Stripe webhook', () => {
  test('refuses a delivery with no signature at all', async ({ request }) => {
    const response = await request.post(ENDPOINT, {
      headers: { 'Content-Type': 'application/json' },
      data: PAYLOAD,
    });

    expect(response.ok()).toBe(false);
    expect(response.status()).not.toBe(200);
  });

  test('refuses a forged signature', async ({ request }) => {
    const response = await request.post(ENDPOINT, {
      headers: {
        'Content-Type': 'application/json',
        /* Shaped like Stripe's header, signed by nobody. */
        'stripe-signature': `t=1700000000,v1=${'a'.repeat(64)}`,
      },
      data: PAYLOAD,
    });

    expect(response.ok()).toBe(false);
    expect(response.status()).not.toBe(200);
  });

  test('tells nobody anything in its response body', async ({ request }) => {
    const response = await request.post(ENDPOINT, {
      headers: { 'Content-Type': 'application/json' },
      data: PAYLOAD,
    });

    const body = await response.text();

    /*
     * The body is for Stripe's retry logic, which reads the status. Anyone
     * else reaching this URL should learn nothing from it - not our
     * configuration state, not a stack trace, not whether an order exists.
     */
    expect(body.length).toBeLessThan(80);
    expect(body).not.toMatch(/secret|stripe_|sk_|whsec|order|postgres/i);
  });

  test('is POST only', async ({ request }) => {
    const response = await request.get(ENDPOINT);

    /*
     * Next answers 405 for a method a route handler does not export. Worth
     * pinning: a GET endpoint that did anything would be reachable from a
     * browser address bar, and therefore from a link in an email.
     */
    expect(response.status()).toBe(405);
  });
});
