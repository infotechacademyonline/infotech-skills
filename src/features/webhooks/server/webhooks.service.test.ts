/**
 * webhooks.service.test.ts
 * What a Stripe event is allowed to make happen.
 *
 * No Stripe, no database, no mocks of either: every dependency arrives as
 * an argument, so the fakes below are plain objects that record what they
 * were asked. That is what makes it cheap to test the cases that matter
 * most here, which are all FAILURES - a crash halfway through, a replayed
 * delivery, an amount that does not match.
 *
 * The load-bearing test is 'grants access on a retry even when the order
 * was already marked paid'. It is the one that stops a paying customer
 * being locked out forever, and it fails on the obvious implementation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderRow } from '@/features/orders/server/orders.repository';
import type { StripeEvent } from './stripe-events.port';
import {
  createWebhooksService,
  type EntitlementsForWebhooks,
  type EventsForWebhooks,
  type OrdersForWebhooks,
} from './webhooks.service';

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
    stripeCheckoutSessionId: 'cs_test_1',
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

function completed(session: Record<string, unknown> = {}): StripeEvent {
  return {
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_1',
        amount_total: 4500,
        currency: 'usd',
        payment_intent: 'pi_test_1',
        ...session,
      },
    },
  };
}

let calls: string[];

function fakeEvents(overrides: Partial<EventsForWebhooks> = {}) {
  const events: EventsForWebhooks = {
    claim: vi.fn(async () => {
      calls.push('claim');
      return true;
    }),
    wasProcessed: vi.fn(async () => false),
    markProcessed: vi.fn(async () => {
      calls.push('markProcessed');
    }),
    markFailed: vi.fn(async () => {
      calls.push('markFailed');
    }),
    ...overrides,
  };
  return events;
}

function fakeOrders(
  order: OrderRow | null = anOrder(),
  overrides: Partial<OrdersForWebhooks> = {},
) {
  const orders: OrdersForWebhooks = {
    getBySession: vi.fn(async () => order),
    transition: vi.fn(async () => {
      calls.push('transition');
      return true;
    }),
    ...overrides,
  };
  return orders;
}

function fakeEntitlements(overrides: Partial<EntitlementsForWebhooks> = {}) {
  const entitlements: EntitlementsForWebhooks = {
    grant: vi.fn(async () => {
      calls.push('grant');
      return { id: 'ent-1' };
    }),
    revoke: vi.fn(async () => 0),
    ...overrides,
  };
  return entitlements;
}

function serviceWith(
  options: {
    events?: EventsForWebhooks;
    orders?: OrdersForWebhooks;
    entitlements?: EntitlementsForWebhooks;
  } = {},
) {
  return createWebhooksService({
    events: options.events ?? fakeEvents(),
    orders: options.orders ?? fakeOrders(),
    entitlements: options.entitlements ?? fakeEntitlements(),
  });
}

beforeEach(() => {
  calls = [];
});

describe('a completed checkout', () => {
  it('marks the order paid and grants access', async () => {
    const orders = fakeOrders();
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      completed(),
    );

    expect(outcome.status).toBe('handled');
    expect(orders.transition).toHaveBeenCalledWith('ord-1', 'paid', {
      stripePaymentIntentId: 'pi_test_1',
    });
    expect(entitlements.grant).toHaveBeenCalledWith({
      userId: 'user-1',
      productId: 'prod-1',
      access: 'download',
      source: 'purchase',
      orderId: 'ord-1',
    });
  });

  it('grants access on a retry even when the order was already paid', async () => {
    /*
     * THE test. A crash between marking paid and granting leaves a
     * customer who has paid and cannot read anything. Stripe retries; the
     * order is no longer pending, so nothing is transitioned - and an
     * implementation that grants only when it won the transition would
     * skip the grant and lock that customer out permanently.
     */
    const orders = fakeOrders(anOrder({ status: 'paid' }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      completed(),
    );

    expect(outcome.status).toBe('handled');
    expect(orders.transition).not.toHaveBeenCalled();
    expect(entitlements.grant).toHaveBeenCalledTimes(1);
  });

  it('grants one entitlement per line of a multi-item order', async () => {
    const orders = fakeOrders(
      anOrder({
        totalCents: 7000,
        subtotalCents: 7000,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            productSlug: 'a',
            productTitle: 'A',
            priceId: 'price-1',
            unitAmountCents: 4500,
            quantity: 1,
          },
          {
            id: 'item-2',
            productId: 'prod-2',
            productSlug: 'b',
            productTitle: 'B',
            priceId: 'price-2',
            unitAmountCents: 2500,
            quantity: 1,
          },
        ],
      }),
    );
    const entitlements = fakeEntitlements();

    await serviceWith({ orders, entitlements }).handle(
      completed({ amount_total: 7000 }),
    );

    expect(entitlements.grant).toHaveBeenCalledTimes(2);
  });

  it('records the event as processed, after the work', async () => {
    const events = fakeEvents();

    await serviceWith({ events }).handle(completed());

    expect(calls).toEqual(['claim', 'transition', 'grant', 'markProcessed']);
  });
});

describe('refusing to grant', () => {
  it('grants nothing when the session total differs from the order', async () => {
    const orders = fakeOrders();
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      completed({ amount_total: 1 }),
    );

    /*
     * A signature proves the event came from Stripe. It does not prove
     * the session was created with the amount we intended, and only our
     * own order row knows that. Disagreement means something we do not
     * understand, and the right response to not understanding a payment
     * is to grant nothing.
     */
    expect(outcome.status).toBe('ignored');
    expect(entitlements.grant).not.toHaveBeenCalled();
    expect(orders.transition).not.toHaveBeenCalled();
  });

  it('grants nothing when the session has no amount at all', async () => {
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ entitlements }).handle(
      completed({ amount_total: null }),
    );

    expect(outcome.status).toBe('ignored');
    expect(entitlements.grant).not.toHaveBeenCalled();
  });

  it('grants nothing when the currency differs', async () => {
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ entitlements }).handle(
      completed({ currency: 'ngn' }),
    );

    expect(outcome.status).toBe('ignored');
    expect(entitlements.grant).not.toHaveBeenCalled();
  });

  it('asks for a retry when no order carries the session yet', async () => {
    /*
     * Checkout writes the order, asks Stripe for a session, then stores
     * the session id. A fast webhook can land in that gap. Answering 200
     * would throw away a real payment, so this must be retryable.
     */
    const orders = fakeOrders(null);
    const events = fakeEvents();

    const outcome = await serviceWith({ orders, events }).handle(completed());

    expect(outcome.status).toBe('retry');
    expect(events.markProcessed).not.toHaveBeenCalled();
    expect(events.markFailed).toHaveBeenCalled();
  });

  it('never grants for a guest order with no user', async () => {
    const orders = fakeOrders(anOrder({ userId: null }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      completed(),
    );

    expect(outcome.status).toBe('handled');
    expect(entitlements.grant).not.toHaveBeenCalled();
  });
});

describe('repeated deliveries', () => {
  it('does nothing twice when the event is already processed', async () => {
    const events = fakeEvents({
      claim: vi.fn(async () => false),
      wasProcessed: vi.fn(async () => true),
    });
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ events, entitlements }).handle(
      completed(),
    );

    expect(outcome.status).toBe('duplicate');
    expect(entitlements.grant).not.toHaveBeenCalled();
  });

  it('finishes the job when a previous delivery claimed it but crashed', async () => {
    /*
     * The row exists, so the claim fails - but `processed_at` is null,
     * which is what an interrupted attempt looks like. Skipping here
     * would preserve a tidy audit log and leave the work half done, so
     * the service deliberately redoes it. Every step is idempotent, so
     * redoing is safe; not redoing is not.
     */
    const events = fakeEvents({
      claim: vi.fn(async () => false),
      wasProcessed: vi.fn(async () => false),
    });
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ events, entitlements }).handle(
      completed(),
    );

    expect(outcome.status).toBe('handled');
    expect(entitlements.grant).toHaveBeenCalledTimes(1);
  });
});

describe('events we do not act on', () => {
  it('acknowledges an unhandled type without claiming it', async () => {
    const events = fakeEvents();

    const outcome = await serviceWith({ events }).handle({
      id: 'evt_2',
      type: 'customer.created',
      data: { object: {} },
    });

    /*
     * Acknowledged rather than refused. A non-2xx for an event we do not
     * care about has Stripe retry it for days and can disable the
     * endpoint, taking the payments we DO care about with it.
     */
    expect(outcome.status).toBe('ignored');
    expect(events.claim).not.toHaveBeenCalled();
  });

  it('marks a pending order failed when its session expires', async () => {
    const orders = fakeOrders();

    const outcome = await serviceWith({ orders }).handle({
      id: 'evt_3',
      type: 'checkout.session.expired',
      data: { object: { id: 'cs_test_1' } },
    });

    expect(outcome.status).toBe('handled');
    expect(orders.transition).toHaveBeenCalledWith('ord-1', 'failed');
  });

  it('leaves a paid order alone when a stale expiry arrives', async () => {
    /*
     * The session expired, but payment landed first. `canTransition`
     * would refuse paid -> failed anyway; this makes sure we never ask.
     */
    const orders = fakeOrders(anOrder({ status: 'paid' }));

    const outcome = await serviceWith({ orders }).handle({
      id: 'evt_4',
      type: 'checkout.session.expired',
      data: { object: { id: 'cs_test_1' } },
    });

    expect(outcome.status).toBe('ignored');
    expect(orders.transition).not.toHaveBeenCalled();
  });
});

describe('when something breaks', () => {
  it('records the reason against the event and rethrows', async () => {
    const events = fakeEvents();
    const entitlements = fakeEntitlements({
      grant: vi.fn(async () => {
        throw new Error('database is on fire');
      }),
    });

    await expect(
      serviceWith({ events, entitlements }).handle(completed()),
    ).rejects.toThrow('database is on fire');

    expect(events.markFailed).toHaveBeenCalledWith(
      'evt_1',
      'database is on fire',
    );
    /* processed_at stays null, so a sweep can still find this one. */
    expect(events.markProcessed).not.toHaveBeenCalled();
  });
});
