/**
 * checkout.service.test.ts
 * The rules of starting a purchase, tested without Stripe or a database.
 *
 * Every dependency arrives as an argument, so there is no `vi.mock` in this
 * file and nothing is patched. The "fakes" below are plain objects that
 * record what they were asked - about twenty lines in total, versus the
 * alternative of imitating the Stripe SDK's shape well enough to fool the
 * real gateway. That saving is the entire reason payments.port.ts exists.
 *
 * The test that matters most is "creates the order before asking for a
 * payment page". It looks trivial and it protects the one invariant whose
 * violation loses money - see the long note at the top of the service.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderRow } from '@/features/orders/server/orders.repository';
import {
  CheckoutError,
  createCheckoutService,
  type OrdersForCheckout,
} from './checkout.service';
import type { CheckoutSessionRequest, PaymentGateway } from './payments.port';

const BASE_URL = 'https://skills.example.test';

/** A pending order as `createPending` would return it, items included. */
function anOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: 'ord-1',
    userId: 'user-1',
    email: 'buyer@example.test',
    status: 'pending',
    subtotalCents: 4500,
    discountCents: 0,
    taxCents: 0,
    totalCents: 4500,
    currency: 'USD',
    stripeCheckoutSessionId: null,
    stripePaymentIntentId: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        productSlug: 'excel-foundations',
        productTitle: 'Excel Foundations',
        priceId: 'price-1',
        unitAmountCents: 4500,
        quantity: 1,
      },
    ],
    ...overrides,
  };
}

/**
 * A shared log of which dependency was called, in order.
 *
 * Asserting on a sequence rather than on each call separately is what lets
 * the "order before session" test say anything at all. `toHaveBeenCalled`
 * on two spies proves both ran; it cannot prove which ran first.
 */
let calls: string[];

function fakeOrders(overrides: Partial<OrdersForCheckout> = {}) {
  const orders: OrdersForCheckout = {
    createPending: vi.fn(async () => {
      calls.push('createPending');
      return anOrder();
    }),
    attachCheckoutSession: vi.fn(async () => {
      calls.push('attachCheckoutSession');
      return true;
    }),
    ...overrides,
  };
  return orders;
}

function fakeGateway(overrides: Partial<PaymentGateway> = {}) {
  const seen: CheckoutSessionRequest[] = [];
  const gateway: PaymentGateway = {
    createCheckoutSession: vi.fn(async (request: CheckoutSessionRequest) => {
      calls.push('createCheckoutSession');
      seen.push(request);
      return { id: 'cs_test_123', url: 'https://pay.example.test/cs_test_123' };
    }),
    /*
     * Checkout never refunds, but the port it implements can. Throwing
     * rather than returning a cheerful fake means that if this service
     * ever grows a refund call by accident, a test says so loudly
     * instead of quietly passing.
     */
    refund: vi.fn(async () => {
      throw new Error('checkout does not refund');
    }),
    /* Likewise: selling a workbook must never start a membership. */
    createSubscriptionSession: vi.fn(async () => {
      throw new Error('checkout does not subscribe');
    }),
    ...overrides,
  };
  return { gateway, seen };
}

function serviceWith(
  options: {
    orders?: OrdersForCheckout;
    gateway?: PaymentGateway;
    isConfigured?: () => boolean;
  } = {},
) {
  return createCheckoutService({
    gateway: options.gateway ?? fakeGateway().gateway,
    orders: options.orders ?? fakeOrders(),
    baseUrl: BASE_URL,
    isConfigured: options.isConfigured ?? (() => true),
  });
}

const BUYER = {
  userId: 'user-1',
  email: 'buyer@example.test',
  productIds: ['prod-1'],
};

beforeEach(() => {
  calls = [];
});

describe('starting a checkout', () => {
  it('creates the order before asking for a payment page', async () => {
    const orders = fakeOrders();
    const { gateway } = fakeGateway();

    await serviceWith({ orders, gateway }).start(BUYER);

    /*
     * The whole point. A payment page that exists before the order does is
     * a page a customer can pay with nothing on our side to record it.
     */
    expect(calls).toEqual([
      'createPending',
      'createCheckoutSession',
      'attachCheckoutSession',
    ]);
  });

  it('returns the order id and the URL to send the customer to', async () => {
    const started = await serviceWith().start(BUYER);

    expect(started).toEqual({
      orderId: 'ord-1',
      url: 'https://pay.example.test/cs_test_123',
    });
  });

  it('prices the payment page from the order, not from the request', async () => {
    const orders = fakeOrders({
      createPending: vi.fn(async () => {
        calls.push('createPending');
        return anOrder({
          totalCents: 9900,
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              productSlug: 'excel-foundations',
              productTitle: 'Excel Foundations',
              priceId: 'price-1',
              unitAmountCents: 9900,
              quantity: 1,
            },
          ],
        });
      }),
    });
    const { gateway, seen } = fakeGateway();

    await serviceWith({ orders, gateway }).start(BUYER);

    expect(seen[0]?.lines).toEqual([
      { name: 'Excel Foundations', unitAmountCents: 9900, quantity: 1 },
    ]);
  });

  it('carries every line of a multi-item order through', async () => {
    const orders = fakeOrders({
      createPending: vi.fn(async () => {
        calls.push('createPending');
        return anOrder({
          subtotalCents: 7000,
          totalCents: 7000,
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              productSlug: 'excel-foundations',
              productTitle: 'Excel Foundations',
              priceId: 'price-1',
              unitAmountCents: 4500,
              quantity: 1,
            },
            {
              id: 'item-2',
              productId: 'prod-2',
              productSlug: 'data-analysis',
              productTitle: 'Data Analysis',
              priceId: 'price-2',
              unitAmountCents: 2500,
              quantity: 1,
            },
          ],
        });
      }),
    });
    const { gateway, seen } = fakeGateway();

    await serviceWith({ orders, gateway }).start({
      ...BUYER,
      productIds: ['prod-1', 'prod-2'],
    });

    expect(seen[0]?.lines).toHaveLength(2);
    expect(seen[0]?.lines.map((line) => line.name)).toEqual([
      'Excel Foundations',
      'Data Analysis',
    ]);
  });

  it('sends the order id, currency and email from the order', async () => {
    const { gateway, seen } = fakeGateway();

    await serviceWith({ gateway }).start(BUYER);

    expect(seen[0]).toMatchObject({
      orderId: 'ord-1',
      currency: 'USD',
      email: 'buyer@example.test',
    });
  });

  it('passes the signed-in buyer through to the order', async () => {
    const orders = fakeOrders();

    await serviceWith({ orders }).start({
      userId: 'user-9',
      email: 'someone@example.test',
      productIds: ['prod-7'],
    });

    expect(orders.createPending).toHaveBeenCalledWith({
      userId: 'user-9',
      email: 'someone@example.test',
      productIds: ['prod-7'],
    });
  });

  it('builds absolute return URLs carrying Stripe’s session placeholder', async () => {
    const { gateway, seen } = fakeGateway();

    await serviceWith({ gateway }).start(BUYER);

    /*
     * Absolute, because Stripe redirects a browser to them from its own
     * domain; a relative path would resolve against checkout.stripe.com.
     * The placeholder is expanded by Stripe, so it must survive verbatim.
     */
    expect(seen[0]?.successUrl).toBe(
      `${BASE_URL}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    );
    expect(seen[0]?.cancelUrl).toBe(
      `${BASE_URL}/checkout/cancelled?order_id=ord-1`,
    );
  });

  it('stores the session id against the order', async () => {
    const orders = fakeOrders();

    await serviceWith({ orders }).start(BUYER);

    expect(orders.attachCheckoutSession).toHaveBeenCalledWith(
      'ord-1',
      'cs_test_123',
    );
  });

  it('still sends the customer onward when the session id was already stored', async () => {
    /*
     * False means another call attached a session first. The idempotency
     * key makes that the same session, so this is not a problem to report
     * to someone who is trying to pay.
     */
    const orders = fakeOrders({
      attachCheckoutSession: vi.fn(async () => {
        calls.push('attachCheckoutSession');
        return false;
      }),
    });

    const started = await serviceWith({ orders }).start(BUYER);

    expect(started.url).toBe('https://pay.example.test/cs_test_123');
  });
});

describe('refusing to start a checkout', () => {
  it('refuses when payments are not configured', async () => {
    const { gateway } = fakeGateway();
    const service = serviceWith({ gateway, isConfigured: () => false });

    await expect(service.start(BUYER)).rejects.toThrow(CheckoutError);
    /* And does not quietly create an unpayable order on the way out. */
    expect(calls).toEqual([]);
  });

  it('reports ISK-CHK-503 when payments are not configured', async () => {
    const service = serviceWith({ isConfigured: () => false });

    await expect(service.start(BUYER)).rejects.toMatchObject({
      code: 'ISK-CHK-503',
    });
  });

  it('refuses an empty basket with ISK-CHK-400', async () => {
    const service = serviceWith();

    await expect(
      service.start({ ...BUYER, productIds: [] }),
    ).rejects.toMatchObject({ code: 'ISK-CHK-400' });
    expect(calls).toEqual([]);
  });

  it('asks for no payment page when the order cannot be priced', async () => {
    const orders = fakeOrders({
      createPending: vi.fn(async () => {
        calls.push('createPending');
        throw new Error('ISK-ORD-404');
      }),
    });
    const { gateway } = fakeGateway();

    await expect(serviceWith({ orders, gateway }).start(BUYER)).rejects.toThrow(
      'ISK-ORD-404',
    );

    /*
     * A product with no active price - the free lead magnet, or a draft -
     * must not reach Stripe. The order attempt failed, so there is nothing
     * to pay for.
     */
    expect(calls).toEqual(['createPending']);
    expect(gateway.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('propagates a gateway failure instead of returning a URL', async () => {
    const { gateway } = fakeGateway({
      createCheckoutSession: vi.fn(async () => {
        calls.push('createCheckoutSession');
        throw new Error('Stripe is unreachable');
      }),
    });

    await expect(serviceWith({ gateway }).start(BUYER)).rejects.toThrow(
      'Stripe is unreachable',
    );

    /*
     * The pending order survives this. That is deliberate and documented:
     * `listStalePending` sweeps it, and the alternative - deleting it -
     * would race with a session Stripe may have created before failing to
     * answer us.
     */
    expect(calls).toEqual(['createPending', 'createCheckoutSession']);
  });
});
