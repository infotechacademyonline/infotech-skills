/**
 * stripe.gateway.test.ts
 * What we actually send to Stripe.
 *
 * This file exists because a mutation test found nothing holding the
 * idempotency keys in place. Replacing the refund key with a random
 * string broke no test - and that mutant, in production, is a customer
 * refunded twice because somebody double-clicked.
 *
 * The gateway takes its client as a function, so a fake Stripe is
 * enough: these assertions are about the request we build, which is the
 * part we own.
 */
import type Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { createStripeGateway } from './stripe.gateway';

function fakeStripe() {
  /*
   * The parameters are declared even though the body ignores them.
   * `vi.fn(async () => ...)` types its calls as an EMPTY tuple, so
   * `mock.calls[0]?.[1]` is `never` and every assertion about what we
   * sent silently checks nothing.
   */
  const refundsCreate = vi.fn(
    async (
      _params: Record<string, unknown>,
      _options?: { idempotencyKey?: string },
    ) => ({
      id: 're_1',
      amount: 4900,
      status: 'succeeded',
    }),
  );

  const sessionsCreate = vi.fn(
    async (
      _params: Record<string, unknown>,
      _options?: { idempotencyKey?: string },
    ) => ({
      id: 'cs_1',
      url: 'https://checkout.stripe.test/c/pay/cs_1',
    }),
  );

  const client = {
    refunds: { create: refundsCreate },
    checkout: { sessions: { create: sessionsCreate } },
  } as unknown as Stripe;

  return { client, refundsCreate, sessionsCreate };
}

const ORDER = '01a26584-c7d5-765e-a899-2949afbca09';

describe('refunding through Stripe', () => {
  it('reverses the payment intent it was given', async () => {
    const { client, refundsCreate } = fakeStripe();

    await createStripeGateway(() => client).refund({
      orderId: ORDER,
      paymentIntentId: 'pi_123',
    });

    expect(refundsCreate.mock.calls[0]?.[0]).toMatchObject({
      payment_intent: 'pi_123',
    });
  });

  it('keys the request on the order, so a second click moves no money', async () => {
    const { client, refundsCreate } = fakeStripe();
    const gateway = createStripeGateway(() => client);

    await gateway.refund({ orderId: ORDER, paymentIntentId: 'pi_123' });
    await gateway.refund({ orderId: ORDER, paymentIntentId: 'pi_123' });

    const first = refundsCreate.mock.calls[0]?.[1]?.idempotencyKey;
    const second = refundsCreate.mock.calls[1]?.[1]?.idempotencyKey;

    /*
     * Stable, and derived from the order. Stripe replays its first
     * answer for a repeated key rather than refunding again - so this
     * single assertion is what stands between a double-click and
     * sending the money twice.
     */
    expect(first).toBe(`refund:${ORDER}`);
    expect(second).toBe(first);
  });

  it('sends no reason, because ours does not fit Stripe\u2019s three', async () => {
    const { client, refundsCreate } = fakeStripe();

    await createStripeGateway(() => client).refund({
      orderId: ORDER,
      paymentIntentId: 'pi_123',
    });

    /* The real reason is a sentence in our audit log, attached to the
       person who decided it. */
    expect(refundsCreate.mock.calls[0]?.[0]).not.toHaveProperty('reason');
  });

  it('reports what Stripe said, not what we hoped', async () => {
    const { client, refundsCreate } = fakeStripe();
    refundsCreate.mockResolvedValue({
      id: 're_9',
      amount: 1234,
      status: 'pending',
    });

    const result = await createStripeGateway(() => client).refund({
      orderId: ORDER,
      paymentIntentId: 'pi_123',
    });

    expect(result).toEqual({
      id: 're_9',
      amountCents: 1234,
      status: 'pending',
    });
  });
});

describe('creating a checkout session', () => {
  it('keys the request on the order too', async () => {
    const { client, sessionsCreate } = fakeStripe();

    await createStripeGateway(() => client).createCheckoutSession({
      orderId: ORDER,
      currency: 'USD',
      email: 'buyer@example.test',
      lines: [
        {
          name: 'A workbook',
          unitAmountCents: 4900,
          quantity: 1,
        },
      ],
      successUrl: 'https://shop.test/ok',
      cancelUrl: 'https://shop.test/no',
    });

    /* Untested until now, for the same reason and with the same
       consequence: two payment pages for one order. */
    expect(sessionsCreate.mock.calls[0]?.[1]?.idempotencyKey).toBe(
      `checkout:${ORDER}`,
    );
  });
});
