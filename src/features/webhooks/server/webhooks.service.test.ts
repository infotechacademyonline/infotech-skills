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
  type SubscriptionsForWebhooks,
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
    /* The refund path's lookup. Same order, found by a different column. */
    getByPaymentIntent: vi.fn(async () => order),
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

function fakeSubscriptions(overrides: Partial<SubscriptionsForWebhooks> = {}) {
  const saved: Parameters<SubscriptionsForWebhooks['upsertFromStripe']>[0][] =
    [];
  const subscriptions: SubscriptionsForWebhooks = {
    upsertFromStripe: vi.fn(async (input) => {
      calls.push('upsertFromStripe');
      saved.push(input);
      return { id: 'sub-row-1', userId: input.userId, status: input.status };
    }),
    planExists: vi.fn(async () => true),
    listMemberProductIds: vi.fn(async () => ['prod-1', 'prod-2']),
    ...overrides,
  };
  return { subscriptions, saved };
}

function serviceWith(
  options: {
    events?: EventsForWebhooks;
    orders?: OrdersForWebhooks;
    entitlements?: EntitlementsForWebhooks;
    subscriptions?: SubscriptionsForWebhooks;
  } = {},
) {
  return createWebhooksService({
    events: options.events ?? fakeEvents(),
    orders: options.orders ?? fakeOrders(),
    entitlements: options.entitlements ?? fakeEntitlements(),
    subscriptions: options.subscriptions ?? fakeSubscriptions().subscriptions,
  });
}

/** A customer.subscription.* event, shaped the way Stripe sends one. */
function subscriptionEvent(
  overrides: Record<string, unknown> = {},
  type = 'customer.subscription.updated',
) {
  return {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    data: {
      object: {
        id: 'sub_live_1',
        customer: 'cus_1',
        status: 'active',
        cancel_at_period_end: false,
        current_period_end: 1_800_000_000,
        metadata: { planId: 'plan-1', userId: 'user-1' },
        ...overrides,
      },
    },
  };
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

/**
 * The refund path.
 *
 * Granting access wrongly and revoking it wrongly are both bugs, but they
 * are not the same bug: an over-eager grant gives a workbook away, and an
 * over-eager revocation takes one from somebody who paid. So most of these
 * cases are about NOT revoking - the statuses that cannot legally become
 * refunded, the partial refund that cannot say which line it came off, and
 * the payload too thin to tell the two apart.
 */
describe('a refund', () => {
  function refunded(charge: Record<string, unknown> = {}): StripeEvent {
    return {
      id: 'evt_refund_1',
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_test_1',
          payment_intent: 'pi_test_1',
          amount: 4500,
          amount_refunded: 4500,
          ...charge,
        },
      },
    };
  }

  it('marks a fully refunded order refunded and takes the access back', async () => {
    const orders = fakeOrders(anOrder({ status: 'paid' }));
    const entitlements = fakeEntitlements({ revoke: vi.fn(async () => 1) });

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded(),
    );

    expect(outcome.status).toBe('handled');
    expect(orders.transition).toHaveBeenCalledWith('ord-1', 'refunded');
    /*
     * Two arguments, not three. Omitting `access` revokes every level for
     * this product rather than only the `download` that fulfilment wrote,
     * so a refund leaves nothing behind.
     */
    expect(entitlements.revoke).toHaveBeenCalledWith('user-1', 'prod-1');
  });

  it('finds the order by payment intent, not by session', async () => {
    const orders = fakeOrders(anOrder({ status: 'paid' }));

    await serviceWith({ orders }).handle(refunded());

    expect(orders.getByPaymentIntent).toHaveBeenCalledWith('pi_test_1');
    /* A Charge has no session id, so asking by session would find nothing. */
    expect(orders.getBySession).not.toHaveBeenCalled();
  });

  it('records a partial refund but leaves access intact', async () => {
    const orders = fakeOrders(anOrder({ status: 'paid' }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded({ amount_refunded: 1000 }),
    );

    expect(outcome.status).toBe('handled');
    expect(orders.transition).toHaveBeenCalledWith(
      'ord-1',
      'partially_refunded',
    );
    /*
     * The load-bearing assertion of this block. A Charge cannot say which
     * line the money came off, so revoking anything here would be a guess
     * that costs a paying customer their workbook.
     */
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it('revokes every line of a multi-item order', async () => {
    const orders = fakeOrders(
      anOrder({
        status: 'paid',
        totalCents: 9000,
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
            productSlug: 'trace-workbook',
            productTitle: 'TRACE Workbook',
            priceId: 'price-2',
            unitAmountCents: 4500,
            quantity: 1,
          },
        ],
      }),
    );
    const entitlements = fakeEntitlements({ revoke: vi.fn(async () => 1) });

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded({ amount: 9000, amount_refunded: 9000 }),
    );

    expect(outcome.status).toBe('handled');
    expect(entitlements.revoke).toHaveBeenCalledTimes(2);
    expect(entitlements.revoke).toHaveBeenCalledWith('user-1', 'prod-1');
    expect(entitlements.revoke).toHaveBeenCalledWith('user-1', 'prod-2');
  });

  it('revokes again on a redelivery, even though the status has moved', async () => {
    /*
     * The mirror of 'grants access on a retry even when the order was
     * already marked paid'. A crash between the transition and the
     * revocation leaves a refunded customer still holding their access,
     * and only a redelivery that revokes UNCONDITIONALLY can finish the
     * job. Skipping on "already refunded" would strand it forever.
     */
    const orders = fakeOrders(anOrder({ status: 'refunded' }));
    const entitlements = fakeEntitlements({ revoke: vi.fn(async () => 1) });

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded(),
    );

    expect(outcome.status).toBe('handled');
    expect(orders.transition).not.toHaveBeenCalled();
    expect(entitlements.revoke).toHaveBeenCalledWith('user-1', 'prod-1');
  });

  it('refuses to refund an order that was never paid', async () => {
    const orders = fakeOrders(anOrder({ status: 'pending' }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded(),
    );

    /*
     * `ignored`, not `retry`. pending -> refunded is not a move the
     * lifecycle will ever allow, so asking Stripe again achieves nothing
     * except three days of retries.
     */
    expect(outcome.status).toBe('ignored');
    expect(orders.transition).not.toHaveBeenCalled();
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it('ignores a partial refund that arrives after a full one', async () => {
    const orders = fakeOrders(anOrder({ status: 'refunded' }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded({ amount_refunded: 1000 }),
    );

    /* Everything is already back. There is nothing left to partly return. */
    expect(outcome.status).toBe('ignored');
    expect(orders.transition).not.toHaveBeenCalled();
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it('asks for the event again when no order carries the intent yet', async () => {
    const events = fakeEvents();
    const orders = fakeOrders(null);
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({
      events,
      orders,
      entitlements,
    }).handle(refunded());

    /*
     * The intent is written when the payment is fulfilled, so a missing
     * one is usually our own write lag rather than a stranger's charge.
     */
    expect(outcome.status).toBe('retry');
    expect(events.markFailed).toHaveBeenCalled();
    expect(events.markProcessed).not.toHaveBeenCalled();
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it('ignores a charge with no payment intent', async () => {
    const orders = fakeOrders(anOrder({ status: 'paid' }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded({ payment_intent: null }),
    );

    expect(outcome.status).toBe('ignored');
    expect(orders.getByPaymentIntent).not.toHaveBeenCalled();
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it('ignores a refund whose amounts cannot be read', async () => {
    const orders = fakeOrders(anOrder({ status: 'paid' }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded({ amount_refunded: '4500' }),
    );

    /*
     * A string where cents belong. Without two numbers there is no way to
     * tell a full refund from a partial one, and those have opposite
     * consequences for access - so act on neither.
     */
    expect(outcome.status).toBe('ignored');
    expect(orders.transition).not.toHaveBeenCalled();
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it('handles a guest order without trying to revoke from nobody', async () => {
    const orders = fakeOrders(anOrder({ status: 'paid', userId: null }));
    const entitlements = fakeEntitlements();

    const outcome = await serviceWith({ orders, entitlements }).handle(
      refunded(),
    );

    expect(outcome.status).toBe('handled');
    expect(orders.transition).toHaveBeenCalledWith('ord-1', 'refunded');
    /* No user, so there was never a grant to take back. */
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });
});

describe('the membership lifecycle', () => {
  it('grants read_online for every member workbook when active', async () => {
    const entitlements = fakeEntitlements();
    const service = serviceWith({ entitlements });

    const outcome = await service.handle(subscriptionEvent() as StripeEvent);

    expect(outcome.status).toBe('handled');
    expect(entitlements.grant).toHaveBeenCalledTimes(2);
    expect(entitlements.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        productId: 'prod-1',
        /* A library card, not a purchase. The whole commercial point
           of selling workbooks alongside membership. */
        access: 'read_online',
        source: 'membership',
      }),
    );
  });

  it('never grants download', async () => {
    const entitlements = fakeEntitlements();
    await serviceWith({ entitlements }).handle(
      subscriptionEvent() as StripeEvent,
    );

    for (const call of (entitlements.grant as ReturnType<typeof vi.fn>).mock
      .calls) {
      expect(call[0].access).not.toBe('download');
    }
  });

  it('expires the grants at the paid-for period end', async () => {
    const entitlements = fakeEntitlements();
    await serviceWith({ entitlements }).handle(
      subscriptionEvent({ current_period_end: 1_800_000_000 }) as StripeEvent,
    );

    /* Without an ends_at the grant outlives the money whenever the
       cancellation event goes missing. */
    expect(entitlements.grant).toHaveBeenCalledWith(
      expect.objectContaining({ endsAt: new Date(1_800_000_000 * 1000) }),
    );
  });

  it('reads the period end from the item when Stripe puts it there', async () => {
    const entitlements = fakeEntitlements();
    await serviceWith({ entitlements }).handle(
      subscriptionEvent({
        current_period_end: undefined,
        items: { data: [{ current_period_end: 1_900_000_000 }] },
      }) as StripeEvent,
    );

    expect(entitlements.grant).toHaveBeenCalledWith(
      expect.objectContaining({ endsAt: new Date(1_900_000_000 * 1000) }),
    );
  });

  it('keeps access while a payment is being retried', async () => {
    const entitlements = fakeEntitlements();
    const outcome = await serviceWith({ entitlements }).handle(
      subscriptionEvent({ status: 'past_due' }) as StripeEvent,
    );

    /* A card expiring on the 3rd should not lock somebody out while
       Stripe retries. Stripe says canceled or unpaid when it gives up. */
    expect(outcome.status).toBe('handled');
    expect(entitlements.grant).toHaveBeenCalled();
    expect(entitlements.revoke).not.toHaveBeenCalled();
  });

  it.each(['canceled', 'unpaid', 'incomplete_expired'])(
    'revokes the grants when the subscription is %s',
    async (status) => {
      const entitlements = fakeEntitlements();
      await serviceWith({ entitlements }).handle(
        subscriptionEvent({ status }) as StripeEvent,
      );

      expect(entitlements.grant).not.toHaveBeenCalled();
      expect(entitlements.revoke).toHaveBeenCalledTimes(2);
    },
  );

  it('revokes only what the membership gave', async () => {
    const entitlements = fakeEntitlements();
    await serviceWith({ entitlements }).handle(
      subscriptionEvent({ status: 'canceled' }) as StripeEvent,
    );

    /* Somebody who subscribed AND bought a workbook keeps the
       workbook. The source argument is the only thing preventing a
       cancellation from confiscating a purchase. */
    expect(entitlements.revoke).toHaveBeenCalledWith(
      'user-1',
      'prod-1',
      'read_online',
      'membership',
    );
  });

  it('ignores a subscription that did not come from our checkout', async () => {
    const entitlements = fakeEntitlements();
    const outcome = await serviceWith({ entitlements }).handle(
      subscriptionEvent({ metadata: {} }) as StripeEvent,
    );

    /* Created in the Stripe dashboard, or another integration on the
       same account. Granting the catalogue on a guess is worse than
       doing nothing. */
    expect(outcome.status).toBe('ignored');
    expect(entitlements.grant).not.toHaveBeenCalled();
  });

  it('asks again for a plan it does not recognise yet', async () => {
    const { subscriptions } = fakeSubscriptions({
      planExists: vi.fn(async () => false),
    });
    const outcome = await serviceWith({ subscriptions }).handle(
      subscriptionEvent() as StripeEvent,
    );

    /* Likeliest cause is this event overtaking the write that created
       the plan. Dropping it would lose a paying member silently. */
    expect(outcome.status).toBe('retry');
  });

  it('records the billing row even with nobody to grant to', async () => {
    const entitlements = fakeEntitlements();
    const { subscriptions } = fakeSubscriptions({
      upsertFromStripe: vi.fn(async (input) => ({
        id: 'sub-row-1',
        userId: null,
        status: input.status,
      })),
    });

    const outcome = await serviceWith({ entitlements, subscriptions }).handle(
      subscriptionEvent({ metadata: { planId: 'plan-1' } }) as StripeEvent,
    );

    /* Somebody is being charged, so the record is worth keeping even
       though there is no account to attach it to. */
    expect(outcome.status).toBe('handled');
    expect(subscriptions.upsertFromStripe).toHaveBeenCalled();
    expect(entitlements.grant).not.toHaveBeenCalled();
  });

  it('writes what Stripe said, not what it inferred', async () => {
    const { subscriptions, saved } = fakeSubscriptions();
    await serviceWith({ subscriptions }).handle(
      subscriptionEvent({ cancel_at_period_end: true }) as StripeEvent,
    );

    expect(saved[0]).toMatchObject({
      stripeSubscriptionId: 'sub_live_1',
      stripeCustomerId: 'cus_1',
      userId: 'user-1',
      planId: 'plan-1',
      status: 'active',
      cancelAtPeriodEnd: true,
    });
  });

  it('takes the customer when Stripe expands it to an object', async () => {
    const { subscriptions, saved } = fakeSubscriptions();
    await serviceWith({ subscriptions }).handle(
      subscriptionEvent({ customer: { id: 'cus_expanded' } }) as StripeEvent,
    );

    expect(saved[0]?.stripeCustomerId).toBe('cus_expanded');
  });

  it('handles created and deleted through the same path', async () => {
    for (const type of [
      'customer.subscription.created',
      'customer.subscription.deleted',
    ]) {
      const { subscriptions } = fakeSubscriptions();
      const outcome = await serviceWith({ subscriptions }).handle(
        subscriptionEvent({}, type) as StripeEvent,
      );

      /* One handler for all three: asking "what does this say the
         subscription IS?" has no ordering problem. */
      expect(outcome.status).toBe('handled');
      expect(subscriptions.upsertFromStripe).toHaveBeenCalled();
    }
  });
});
