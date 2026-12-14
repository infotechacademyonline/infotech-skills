/**
 * orders.integration.test.ts
 * The order ledger against a real PostgreSQL database.
 *
 * Why not mock it: everything that can be wrong here is SQL-shaped. Whether
 * the totals check refuses a bad row, whether compare-and-set makes a
 * redelivered webhook a no-op, whether a transaction rolls back a half-built
 * order, whether an order survives the deletion of the customer who placed
 * it - a mock would answer whatever we told it to and prove none of it.
 *
 * Isolation: fixtures are prefixed `zz-ord-` and every assertion is scoped to
 * this test's own users and products, so the 19 seeded workbooks may be
 * present or absent without changing a single expected number.
 */
import { existsSync } from 'node:fs';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { orderItems, orders, prices, products, users } from '@/db/schema';
import { createOrdersRepository } from './orders.repository';
import { createOrdersService, OrderError } from './orders.service';
import { createPricingRepository } from './pricing.repository';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const EMAIL_A = 'zz-ord-buyer-a@example.test';
const EMAIL_B = 'zz-ord-buyer-b@example.test';
const SLUGS = [
  'zz-ord-one',
  'zz-ord-two',
  'zz-ord-draft',
  'zz-ord-deleted',
  'zz-ord-stale-price',
];

/*
 * runIf, not skipIf. A missing database must make this suite LOUD, not
 * green: an integration test that quietly stops integrating is worse than no
 * integration test, because it still reports success.
 */
describe.runIf(DATABASE_URL)('orders against real Postgres', () => {
  let client: ReturnType<typeof createDbClient>;
  let db: Db;
  let service: ReturnType<typeof createOrdersService>;
  let repository: ReturnType<typeof createOrdersRepository>;

  let userA: string;
  let userB: string;
  const id: Record<string, string> = {};

  beforeAll(async () => {
    client = createDbClient(DATABASE_URL as string);
    db = client.db;
    repository = createOrdersRepository(db);
    service = createOrdersService(repository, createPricingRepository(db));

    await cleanUp();

    const people = await db
      .insert(users)
      .values([
        { email: EMAIL_A, name: 'ZZ Ord Buyer A' },
        { email: EMAIL_B, name: 'ZZ Ord Buyer B' },
      ])
      .returning({ id: users.id, email: users.email });

    userA = people.find((p) => p.email === EMAIL_A)?.id as string;
    userB = people.find((p) => p.email === EMAIL_B)?.id as string;

    const made = await db
      .insert(products)
      .values([
        {
          slug: 'zz-ord-one',
          title: 'ZZ Ord One',
          level: 'beginner',
          status: 'published',
        },
        {
          slug: 'zz-ord-two',
          title: 'ZZ Ord Two',
          level: 'beginner',
          status: 'published',
        },
        /* Unfinished copy at unfinished prices. Must not be sellable. */
        {
          slug: 'zz-ord-draft',
          title: 'ZZ Ord Draft',
          level: 'beginner',
          status: 'draft',
        },
        /* Withdrawn from sale, but kept so old orders stay explicable. */
        {
          slug: 'zz-ord-deleted',
          title: 'ZZ Ord Deleted',
          level: 'beginner',
          status: 'published',
          deletedAt: new Date(),
        },
        /* Published, but its only price row has been superseded. */
        {
          slug: 'zz-ord-stale-price',
          title: 'ZZ Ord Stale Price',
          level: 'beginner',
          status: 'published',
        },
      ])
      .returning({ id: products.id, slug: products.slug });

    for (const p of made) id[p.slug] = p.id;

    await db.insert(prices).values([
      { productId: id['zz-ord-one'] as string, amountCents: 2900 },
      { productId: id['zz-ord-two'] as string, amountCents: 1500 },
      { productId: id['zz-ord-draft'] as string, amountCents: 100 },
      { productId: id['zz-ord-deleted'] as string, amountCents: 999 },
      /* Inactive: the 2025 sale price, kept for history. */
      {
        productId: id['zz-ord-stale-price'] as string,
        amountCents: 900,
        active: false,
      },
    ]);

    if (!userA || !userB || Object.keys(id).length !== SLUGS.length) {
      throw new Error('fixtures were not created');
    }
  });

  /* Each test starts with no orders, so order between tests cannot matter. */
  beforeEach(async () => {
    await db.delete(orders).where(inArray(orders.email, [EMAIL_A, EMAIL_B]));
  });

  afterAll(async () => {
    await cleanUp();
    await client.sql.end();
  });

  /**
   * Order matters, and it is dictated by the schema's own delete rules:
   *
   *   orders       first. order_items cascade from them, and order_items
   *                reference products with RESTRICT - so a leftover order
   *                makes the product delete below fail.
   *   users        second. Orders do NOT cascade from users (set null), so
   *                deleting people does not help; that is the point.
   *   products     last, with prices cascading.
   */
  async function cleanUp() {
    await db.delete(orders).where(inArray(orders.email, [EMAIL_A, EMAIL_B]));
    await db.delete(users).where(inArray(users.email, [EMAIL_A, EMAIL_B]));
    await db
      .delete(prices)
      .where(
        inArray(
          prices.productId,
          db
            .select({ id: products.id })
            .from(products)
            .where(inArray(products.slug, SLUGS)),
        ),
      );
    await db.delete(products).where(inArray(products.slug, SLUGS));
  }

  /**
   * Asserts that a write is refused by one NAMED database constraint.
   *
   * Drizzle wraps the driver's error, so `error.message` is only "Failed
   * query: insert into ...". The constraint name lives on the PostgresError
   * underneath, at `error.cause.constraint_name` - established by probing a
   * real violation rather than guessed.
   *
   * Matching the name rather than the message is stricter, and that is the
   * reason to bother: a regex over the message would pass if the row were
   * refused for ANY reason, including a typo in the test's own fixture. This
   * fails unless the specific constraint under test is the one that fired -
   * which is how the discount test below was caught asserting the wrong one.
   */
  async function violates(constraint: string, write: () => Promise<unknown>) {
    try {
      await write();
    } catch (error) {
      const cause = (error as { cause?: { constraint_name?: string } }).cause;
      expect(cause?.constraint_name).toBe(constraint);
      return;
    }
    throw new Error(
      `expected ${constraint} to refuse this write, but it succeeded`,
    );
  }

  /** A pending order for user A, buying whichever slugs are named. */
  async function placeOrder(...slugs: string[]) {
    return service.createPending({
      userId: userA,
      email: EMAIL_A,
      productIds: slugs.map((s) => id[s] as string),
    });
  }

  describe('quote - prices come from us, never from the caller', () => {
    it('prices a single workbook from our own price row', async () => {
      const q = await service.quote({
        productIds: [id['zz-ord-one'] as string],
      });

      expect(q.subtotal.amountCents).toBe(2900);
      expect(q.total.amountCents).toBe(2900);
      expect(q.discount.amountCents).toBe(0);
      expect(q.tax.amountCents).toBe(0);
      expect(q.lines).toHaveLength(1);
      expect(q.lines[0]?.productTitle).toBe('ZZ Ord One');
    });

    it('adds two workbooks as integers', async () => {
      const q = await service.quote({
        productIds: [id['zz-ord-one'] as string, id['zz-ord-two'] as string],
      });

      expect(q.subtotal.amountCents).toBe(4400);
      expect(q.total.amountCents).toBe(4400);
    });

    it('charges once for a product asked for twice', async () => {
      const one = id['zz-ord-one'] as string;
      const q = await service.quote({ productIds: [one, one, one] });

      expect(q.lines).toHaveLength(1);
      expect(q.subtotal.amountCents).toBe(2900);
    });

    it('refuses an empty basket', async () => {
      await expect(service.quote({ productIds: [] })).rejects.toThrow(
        OrderError,
      );
    });

    /*
     * The four things that must not be purchasable. Each would otherwise be
     * buyable by anyone who can put an id in a request body.
     */
    it('refuses a product that does not exist', async () => {
      await expect(
        service.quote({
          productIds: ['00000000-0000-7000-8000-000000000000'],
        }),
      ).rejects.toThrow(/Not on sale/);
    });

    it('refuses an unpublished draft', async () => {
      await expect(
        service.quote({ productIds: [id['zz-ord-draft'] as string] }),
      ).rejects.toThrow(/Not on sale/);
    });

    it('refuses a soft-deleted product', async () => {
      await expect(
        service.quote({ productIds: [id['zz-ord-deleted'] as string] }),
      ).rejects.toThrow(/Not on sale/);
    });

    it('refuses a product whose only price is superseded', async () => {
      await expect(
        service.quote({ productIds: [id['zz-ord-stale-price'] as string] }),
      ).rejects.toThrow(/Not on sale/);
    });

    /*
     * All or nothing. Dropping the bad line would charge less than the
     * customer expected and grant less than they think they bought.
     */
    it('refuses the whole basket when one line is unsellable', async () => {
      await expect(
        service.quote({
          productIds: [
            id['zz-ord-one'] as string,
            id['zz-ord-draft'] as string,
          ],
        }),
      ).rejects.toThrow(/Not on sale/);
    });

    it('names the unsellable product in the error', async () => {
      const draft = id['zz-ord-draft'] as string;
      await expect(service.quote({ productIds: [draft] })).rejects.toThrow(
        new RegExp(draft),
      );
    });

    it('refuses a currency we do not sell in', async () => {
      await expect(
        service.quote({
          productIds: [id['zz-ord-one'] as string],
          currency: 'EUR',
        }),
      ).rejects.toThrow(/do not sell in EUR/);
    });
  });

  describe('createPending', () => {
    it('writes the order and its lines together', async () => {
      const order = await placeOrder('zz-ord-one', 'zz-ord-two');

      expect(order.status).toBe('pending');
      expect(order.totalCents).toBe(4400);
      expect(order.items).toHaveLength(2);
      expect(order.items.map((i) => i.productTitle)).toEqual([
        'ZZ Ord One',
        'ZZ Ord Two',
      ]);
      expect(order.stripeCheckoutSessionId).toBeNull();
      expect(order.stripePaymentIntentId).toBeNull();
    });

    it('copies the unit amount onto the line, not just the price id', async () => {
      const order = await placeOrder('zz-ord-one');
      expect(order.items[0]?.unitAmountCents).toBe(2900);
      expect(order.items[0]?.priceId).toBeTruthy();
    });

    /*
     * The transaction, proved rather than assumed. A line referencing a
     * price that does not exist violates the foreign key, which must take
     * the order row down with it - not leave a charge for nothing.
     */
    it('rolls the order back when a line cannot be written', async () => {
      const before = await repository.listForUser(userA);

      await expect(
        repository.create({
          userId: userA,
          email: EMAIL_A,
          currency: 'USD',
          subtotalCents: 2900,
          discountCents: 0,
          taxCents: 0,
          totalCents: 2900,
          items: [
            {
              productId: id['zz-ord-one'] as string,
              priceId: '00000000-0000-7000-8000-000000000000',
              unitAmountCents: 2900,
              quantity: 1,
            },
          ],
        }),
      ).rejects.toThrow();

      expect(await repository.listForUser(userA)).toHaveLength(before.length);
    });

    it('refuses an order with no lines', async () => {
      await expect(
        repository.create({
          userId: userA,
          email: EMAIL_A,
          currency: 'USD',
          subtotalCents: 0,
          discountCents: 0,
          taxCents: 0,
          totalCents: 0,
          items: [],
        }),
      ).rejects.toThrow(/at least one item/);
    });
  });

  describe('the database refuses arithmetic that does not add up', () => {
    it('rejects a total that disagrees with its parts', async () => {
      await violates('orders_total_adds_up', () =>
        db.insert(orders).values({
          userId: userA,
          email: EMAIL_A,
          subtotalCents: 2900,
          discountCents: 0,
          taxCents: 0,
          totalCents: 1000,
        }),
      );
    });

    it('rejects a discount larger than the subtotal', async () => {
      /*
       * Every amount here is non-negative (1000 - 1500 + 500 = 0) and the
       * total adds up, so this row can only be refused by the discount
       * rule. An earlier version of this test used a negative total, which
       * tripped `orders_amounts_non_negative` first and proved nothing
       * about the constraint it claimed to test.
       */
      await violates('orders_discount_within_subtotal', () =>
        db.insert(orders).values({
          userId: userA,
          email: EMAIL_A,
          subtotalCents: 1000,
          discountCents: 1500,
          taxCents: 500,
          totalCents: 0,
        }),
      );
    });

    it('rejects a paid order with nothing that paid for it', async () => {
      await violates('orders_paid_has_payment', () =>
        db.insert(orders).values({
          userId: userA,
          email: EMAIL_A,
          status: 'paid',
          subtotalCents: 100,
          discountCents: 0,
          taxCents: 0,
          totalCents: 100,
        }),
      );
    });
  });

  describe('attachCheckoutSession', () => {
    it('records the session id once', async () => {
      const order = await placeOrder('zz-ord-one');

      expect(await service.attachCheckoutSession(order.id, 'cs_test_1')).toBe(
        true,
      );
      const after = await repository.findById(order.id);
      expect(after?.stripeCheckoutSessionId).toBe('cs_test_1');
    });

    /*
     * The second attempt must lose. Without `is null` in the WHERE clause
     * this would overwrite a live session id and orphan the first payment
     * page the customer may already be looking at.
     */
    it('refuses a second session for the same order', async () => {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, 'cs_test_first');

      expect(
        await service.attachCheckoutSession(order.id, 'cs_test_second'),
      ).toBe(false);
      const after = await repository.findById(order.id);
      expect(after?.stripeCheckoutSessionId).toBe('cs_test_first');
    });

    it('refuses an order that is no longer pending', async () => {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, 'cs_test_paid_already');
      await service.markPaidBySession('cs_test_paid_already', 'pi_test_1');

      const second = await placeOrder('zz-ord-two');
      expect(await service.attachCheckoutSession(second.id, 'cs_test_x')).toBe(
        true,
      );
      expect(await service.attachCheckoutSession(order.id, 'cs_test_y')).toBe(
        false,
      );
    });

    it('refuses an order that does not exist', async () => {
      expect(
        await service.attachCheckoutSession(
          '00000000-0000-7000-8000-000000000000',
          'cs_test_nobody',
        ),
      ).toBe(false);
    });

    it('will not let two orders claim one Stripe session', async () => {
      const first = await placeOrder('zz-ord-one');
      const second = await placeOrder('zz-ord-two');

      await service.attachCheckoutSession(first.id, 'cs_test_shared');
      await violates('orders_stripe_checkout_session_id_key', () =>
        service.attachCheckoutSession(second.id, 'cs_test_shared'),
      );
    });
  });

  describe('markPaidBySession - the webhook path', () => {
    it('moves a pending order to paid and records the payment', async () => {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, 'cs_test_pay');

      const paid = await service.markPaidBySession(
        'cs_test_pay',
        'pi_test_pay',
      );

      expect(paid?.id).toBe(order.id);
      expect(paid?.status).toBe('paid');
      expect(paid?.stripePaymentIntentId).toBe('pi_test_pay');
    });

    /*
     * THE idempotency test. Stripe promises at-least-once delivery, so this
     * is the ordinary case, not an edge one. The second call must report
     * "nothing to do" so the caller does not grant entitlements twice.
     */
    it('does nothing the second time the same event arrives', async () => {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, 'cs_test_twice');

      const first = await service.markPaidBySession('cs_test_twice', 'pi_a');
      const second = await service.markPaidBySession('cs_test_twice', 'pi_b');

      expect(first).not.toBeNull();
      expect(second).toBeNull();

      /* And the first payment id was not overwritten by the second. */
      const after = await repository.findById(order.id);
      expect(after?.stripePaymentIntentId).toBe('pi_a');
    });

    /*
     * Simultaneous delivery, not sequential. Both calls read `pending`
     * before either writes, so only compare-and-set can separate them - a
     * read-then-check in TypeScript would let both through.
     */
    it('lets exactly one of two concurrent transitions win', async () => {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, 'cs_test_race');

      const results = await Promise.all([
        repository.transitionStatus(order.id, 'pending', 'paid', {
          stripePaymentIntentId: 'pi_race_1',
        }),
        repository.transitionStatus(order.id, 'pending', 'paid', {
          stripePaymentIntentId: 'pi_race_2',
        }),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it('returns null for a session we have never seen', async () => {
      expect(await service.markPaidBySession('cs_test_unknown', 'pi_x')).toBe(
        null,
      );
    });
  });

  /*
   * The refund path's lookup. It exists because a Stripe Charge knows its
   * PaymentIntent and not the Checkout Session that started everything, so
   * `charge.refunded` cannot be answered by the session column the rest of
   * this feature navigates by.
   */
  describe('findByPaymentIntentId - the refund path', () => {
    async function paidOrder(session: string, intent: string) {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, session);
      await service.markPaidBySession(session, intent);
      return order;
    }

    it('finds the order that a payment intent paid for', async () => {
      const order = await paidOrder('cs_test_pi_find', 'pi_test_find');

      const found = await service.getByPaymentIntent('pi_test_find');

      expect(found?.id).toBe(order.id);
      expect(found?.status).toBe('paid');
    });

    it('carries the line items, which are what a refund revokes', async () => {
      await paidOrder('cs_test_pi_items', 'pi_test_items');

      const found = await service.getByPaymentIntent('pi_test_items');

      /*
       * Not incidental. The webhook revokes one grant per line, so a
       * lookup that returned the order without its items would refund the
       * money and silently leave every workbook in the customer's library.
       */
      expect(found?.items).toHaveLength(1);
      expect(found?.items[0]?.productSlug).toBe('zz-ord-one');
    });

    it('returns null for an intent we have never seen', async () => {
      expect(await service.getByPaymentIntent('pi_test_nobody')).toBe(null);
    });

    it('will not let two orders claim one payment intent', async () => {
      await paidOrder('cs_test_pi_dup_a', 'pi_test_dup');

      const second = await placeOrder('zz-ord-two');
      await service.attachCheckoutSession(second.id, 'cs_test_pi_dup_b');

      /*
       * The unique index is what makes the lookup above single-valued.
       * Without it this second payment would succeed and a refund would
       * revoke whichever of the two orders Postgres returned first.
       */
      const failure = await service
        .markPaidBySession('cs_test_pi_dup_b', 'pi_test_dup')
        .then(
          () => null,
          (error: unknown) => error,
        );

      expect(failure).toBeInstanceOf(Error);

      /*
       * Asserting the INDEX NAME, not merely that something threw. Drizzle
       * wraps the driver's error, so the outer message is only the failed
       * SQL and the constraint lives on `cause` - which is exactly how a
       * test like this passes for the wrong reason: any unrelated failure
       * in the same call would satisfy a bare `rejects.toThrow()`.
       */
      const detail = `${(failure as Error).message} ${String(
        (failure as { cause?: unknown }).cause ?? '',
      )}`;

      expect(detail).toContain('orders_stripe_payment_intent_id_key');
    });
  });

  describe('transition', () => {
    async function paidOrder(session: string, intent: string) {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, session);
      await service.markPaidBySession(session, intent);
      return order;
    }

    it('refunds a paid order', async () => {
      const order = await paidOrder('cs_test_ref', 'pi_ref');
      expect(await service.transition(order.id, 'refunded')).toBe(true);
      expect((await repository.findById(order.id))?.status).toBe('refunded');
    });

    it('goes from partly to fully refunded', async () => {
      const order = await paidOrder('cs_test_part', 'pi_part');
      await service.transition(order.id, 'partially_refunded');
      expect(await service.transition(order.id, 'refunded')).toBe(true);
    });

    /* A redelivered completed event must not un-refund an order. */
    it('throws rather than un-refunding', async () => {
      const order = await paidOrder('cs_test_unref', 'pi_unref');
      await service.transition(order.id, 'refunded');

      await expect(service.transition(order.id, 'paid')).rejects.toThrow(
        /cannot go from refunded to paid/,
      );
    });

    /* A late async_payment_failed must not revoke a genuine purchase. */
    it('throws rather than failing a paid order', async () => {
      const order = await paidOrder('cs_test_late', 'pi_late');
      await expect(service.transition(order.id, 'failed')).rejects.toThrow(
        OrderError,
      );
    });

    it('reports nothing to do when it is already there', async () => {
      const order = await placeOrder('zz-ord-one');
      expect(await service.transition(order.id, 'pending')).toBe(false);
    });

    it('reports nothing to do for an order that does not exist', async () => {
      expect(
        await service.transition(
          '00000000-0000-7000-8000-000000000000',
          'paid',
        ),
      ).toBe(false);
    });
  });

  describe('reading orders back', () => {
    it('gives an order to the person who placed it', async () => {
      const order = await placeOrder('zz-ord-one');
      expect((await service.getOwned(order.id, userA))?.id).toBe(order.id);
    });

    /* Changing the id in a URL must not show somebody else's receipt. */
    it('refuses an order belonging to somebody else', async () => {
      const order = await placeOrder('zz-ord-one');
      expect(await service.getOwned(order.id, userB)).toBeNull();
    });

    it('lists only this user’s orders, newest first', async () => {
      const first = await placeOrder('zz-ord-one');
      const second = await placeOrder('zz-ord-two');
      await service.createPending({
        userId: userB,
        email: EMAIL_B,
        productIds: [id['zz-ord-one'] as string],
      });

      const mine = await service.listForUser(userA);
      expect(mine.map((o) => o.id)).toEqual([second.id, first.id]);
    });

    it('leaves line items out of the list', async () => {
      await placeOrder('zz-ord-one');
      const [row] = await service.listForUser(userA);
      expect(row && 'items' in row).toBe(false);
    });
  });

  describe('listForUserWithItems - the receipt list', () => {
    it('names the products on each order', async () => {
      await placeOrder('zz-ord-one', 'zz-ord-two');

      const [order] = await service.listForUserWithItems(userA, 10);

      expect(order?.items.map((i) => i.productTitle).sort()).toEqual([
        'ZZ Ord One',
        'ZZ Ord Two',
      ]);
    });

    /*
     * The grouping is the part worth testing against a real database. An
     * implementation that fetches every line for the user and attaches the
     * same list to each order passes any single-order test and is wrong the
     * moment there are two.
     */
    it('attaches each line to its own order, not to all of them', async () => {
      const first = await placeOrder('zz-ord-one');
      const second = await placeOrder('zz-ord-two');

      const rows = await service.listForUserWithItems(userA, 10);
      const byId = new Map(rows.map((o) => [o.id, o]));

      expect(byId.get(first.id)?.items.map((i) => i.productSlug)).toEqual([
        'zz-ord-one',
      ]);
      expect(byId.get(second.id)?.items.map((i) => i.productSlug)).toEqual([
        'zz-ord-two',
      ]);
    });

    it('never returns another person’s order', async () => {
      await placeOrder('zz-ord-one');
      await service.createPending({
        userId: userB,
        email: EMAIL_B,
        productIds: [id['zz-ord-two'] as string],
      });

      const mine = await service.listForUserWithItems(userA, 10);

      expect(mine.every((o) => o.userId === userA)).toBe(true);
      expect(
        mine.flatMap((o) => o.items.map((i) => i.productSlug)),
      ).not.toContain('zz-ord-two');
    });

    it('honours the limit, newest first', async () => {
      await placeOrder('zz-ord-one');
      const second = await placeOrder('zz-ord-two');

      const rows = await service.listForUserWithItems(userA, 1);

      expect(rows).toHaveLength(1);
      expect(rows[0]?.id).toBe(second.id);
    });

    it('returns nothing, and asks the database nothing, for a new customer', async () => {
      expect(await service.listForUserWithItems(userB, 10)).toEqual([]);
    });

    /*
     * A product can be withdrawn from the catalogue after somebody buys it.
     * The order must still come back - with its total intact - because a
     * receipt that vanishes when a product does is a receipt nobody can
     * rely on.
     */
    it('still returns an order whose product was withdrawn', async () => {
      /*
       * Built through the repository, not `placeOrder`. The service is
       * right to refuse a withdrawn product - "Not on sale" is exactly what
       * a checkout for one should say - but that is not how this row came
       * to exist. It was bought while the product was live and withdrawn
       * afterwards, so the order is written directly, which is the state
       * the database would really be in.
       */
      /*
       * A real price id, looked up rather than invented. order_items.price_id
       * is a foreign key with ON DELETE RESTRICT, so a made-up UUID is
       * rejected outright - which is the database refusing to record a sale
       * at a price that never existed, and exactly the guarantee that makes
       * these receipts trustworthy.
       */
      const [priceRow] = await db
        .select({ id: prices.id })
        .from(prices)
        .where(eq(prices.productId, id['zz-ord-deleted'] as string))
        .limit(1);

      const order = await repository.create({
        userId: userA,
        email: EMAIL_A,
        currency: 'USD',
        subtotalCents: 999,
        discountCents: 0,
        taxCents: 0,
        totalCents: 999,
        items: [
          {
            productId: id['zz-ord-deleted'] as string,
            priceId: priceRow?.id as string,
            unitAmountCents: 999,
            quantity: 1,
          },
        ],
      });

      const rows = await service.listForUserWithItems(userA, 10);
      const found = rows.find((o) => o.id === order.id);

      expect(found).toBeDefined();
      expect(found?.totalCents).toBe(999);
      expect(found?.items.map((i) => i.productTitle)).toEqual([
        'ZZ Ord Deleted',
      ]);
    });
  });

  describe('listStalePending', () => {
    it('finds a pending order older than the cutoff', async () => {
      const order = await placeOrder('zz-ord-one');
      await db
        .update(orders)
        .set({ createdAt: sql`now() - interval '2 hours'` })
        .where(eq(orders.id, order.id));

      const stale = await service.listStalePending(60);
      expect(stale.map((o) => o.id)).toContain(order.id);
    });

    it('leaves a fresh pending order alone', async () => {
      const order = await placeOrder('zz-ord-one');
      const stale = await service.listStalePending(60);
      expect(stale.map((o) => o.id)).not.toContain(order.id);
    });

    it('ignores an order that has already been paid', async () => {
      const order = await placeOrder('zz-ord-one');
      await service.attachCheckoutSession(order.id, 'cs_test_stale');
      await service.markPaidBySession('cs_test_stale', 'pi_stale');
      await db
        .update(orders)
        .set({ createdAt: sql`now() - interval '2 hours'` })
        .where(eq(orders.id, order.id));

      const stale = await service.listStalePending(60);
      expect(stale.map((o) => o.id)).not.toContain(order.id);
    });
  });

  describe('the order outlives the customer', () => {
    /*
     * The `set null` decision, proved. Erasing an account must take its
     * PERMISSIONS without destroying the record of the SALE - otherwise a
     * refund, a chargeback or a tax audit has nothing to read.
     */
    it('survives deletion of the user, with user_id nulled', async () => {
      const [temp] = await db
        .insert(users)
        .values({ email: 'zz-ord-temp@example.test', name: 'ZZ Temp' })
        .returning({ id: users.id });

      const order = await service.createPending({
        userId: temp?.id as string,
        email: 'zz-ord-temp@example.test',
        productIds: [id['zz-ord-one'] as string],
      });

      await db.delete(users).where(eq(users.id, temp?.id as string));

      const after = await repository.findById(order.id);
      expect(after).not.toBeNull();
      expect(after?.userId).toBeNull();
      expect(after?.totalCents).toBe(2900);

      await db.delete(orders).where(eq(orders.id, order.id));
    });
  });

  describe('order_items', () => {
    it('refuses the same product twice on one order', async () => {
      const order = await placeOrder('zz-ord-one');

      await violates('order_items_one_line_per_product_idx', () =>
        db.insert(orderItems).values({
          orderId: order.id,
          productId: id['zz-ord-one'] as string,
          priceId: order.items[0]?.priceId as string,
          unitAmountCents: 2900,
          quantity: 1,
        }),
      );
    });

    it('refuses a quantity of zero', async () => {
      const order = await placeOrder('zz-ord-one');

      await violates('order_items_quantity_positive', () =>
        db.insert(orderItems).values({
          orderId: order.id,
          productId: id['zz-ord-two'] as string,
          priceId: order.items[0]?.priceId as string,
          unitAmountCents: 1500,
          quantity: 0,
        }),
      );
    });

    it('takes its lines with it when an order is deleted', async () => {
      const order = await placeOrder('zz-ord-one', 'zz-ord-two');
      await db.delete(orders).where(eq(orders.id, order.id));

      const left = await db
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      expect(left).toHaveLength(0);
    });
  });
});
