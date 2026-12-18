/**
 * order-board.integration.test.ts
 * The Orders screen's queries, against real PostgreSQL.
 *
 * Two things here can only be checked against the real engine. The
 * first is the raw subqueries that fetch a single item's title and the
 * item count: written with an embedded Drizzle column they would render
 * unqualified, resolve against the wrong table, and return nothing
 * while raising no error. The second is money - every figure above the
 * table is a filtered SUM, and a status in the wrong filter overstates
 * the shop's takings on a screen people quote from.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import {
  orderItems,
  orders,
  prices,
  products,
  productVersions,
  users,
} from '@/db/schema';
import {
  readOrderDetail,
  readOrderSummary,
  readOrders,
  readOrderViewCounts,
} from './order-board';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-obd-';

class Rollback extends Error {}

describeIfDb('the order board - against real Postgres', () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    const client = createDbClient(DATABASE_URL as string);
    db = client.db;
    close = () => client.sql.end();
  });

  afterAll(async () => {
    await close();
  });

  async function inSnapshot(fn: (tx: Db) => Promise<void>): Promise<void> {
    try {
      await db.transaction(
        async (tx) => {
          await fn(tx as unknown as Db);
          throw new Rollback();
        },
        { isolationLevel: 'repeatable read' },
      );
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  }

  async function makeProduct(
    tx: Db,
    tag: string,
    amountCents: number,
  ): Promise<{ productId: string; priceId: string }> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag} workbook`,
        level: 'all_levels',
        status: 'published',
      })
      .returning({ id: products.id });

    const productId = (product as { id: string }).id;

    await tx.insert(productVersions).values({
      productId,
      versionLabel: '1.0',
      storageKey: `${PREFIX}${tag}.pdf`,
    });

    const [price] = await tx
      .insert(prices)
      .values({ productId, amountCents, currency: 'USD', active: true })
      .returning({ id: prices.id });

    return { productId, priceId: (price as { id: string }).id };
  }

  async function makeOrder(
    tx: Db,
    tag: string,
    status: 'paid' | 'failed' | 'refunded' | 'partially_refunded' | 'pending',
    totalCents: number,
    items: { productId: string; priceId: string }[] = [],
  ): Promise<number> {
    const [user] = await tx
      .insert(users)
      .values({
        name: `${PREFIX}${tag}`,
        email: `${PREFIX}${tag}@example.test`,
        emailVerified: true,
      })
      .returning({ id: users.id });

    const [order] = await tx
      .insert(orders)
      .values({
        userId: (user as { id: string }).id,
        email: `${PREFIX}${tag}@example.test`,
        status,
        /* The table refuses a paid order with no payment behind it. */
        stripePaymentIntentId: status === 'paid' ? `pi_${PREFIX}${tag}` : null,
        subtotalCents: totalCents,
        totalCents,
        currency: 'USD',
      })
      .returning({ id: orders.id, number: orders.orderNumber });

    const row = order as { id: string; number: number };

    for (const item of items) {
      await tx.insert(orderItems).values({
        orderId: row.id,
        productId: item.productId,
        priceId: item.priceId,
        quantity: 1,
        unitAmountCents: totalCents,
      });
    }

    return row.number;
  }

  describe('the figures above the table', () => {
    it('counts takings and refunds apart', async () => {
      await inSnapshot(async (tx) => {
        const window = new Date(Date.now() - 86_400_000);
        const before = await readOrderSummary(tx, window);

        const product = await makeProduct(tx, 'sum', 2900);
        await makeOrder(tx, 'sum-paid', 'paid', 2900, [product]);
        await makeOrder(tx, 'sum-ref', 'refunded', 1000, [product]);

        const after = await readOrderSummary(tx, window);

        /* A refund folded into gross would overstate the shop's
           takings on the figure the owner reads first. */
        expect(after.grossCents).toBe(before.grossCents + 2900);
        expect(after.refundedCents).toBe(before.refundedCents + 1000);
      });
    });

    it('ignores anything older than the window', async () => {
      await inSnapshot(async (tx) => {
        const product = await makeProduct(tx, 'win', 2900);
        await makeOrder(tx, 'win-paid', 'paid', 2900, [product]);

        const future = new Date(Date.now() + 86_400_000);
        const summary = await readOrderSummary(tx, future);

        expect(summary.grossCents).toBe(0);
      });
    });
  });

  describe('the tabs', () => {
    it('counts the same way the tabs filter', async () => {
      await inSnapshot(async (tx) => {
        const before = await readOrderViewCounts(tx);

        const product = await makeProduct(tx, 'tab', 2900);
        await makeOrder(tx, 'tab-paid', 'paid', 2900, [product]);
        await makeOrder(tx, 'tab-failed', 'failed', 2900);
        await makeOrder(tx, 'tab-free', 'paid', 0, [product]);

        const after = await readOrderViewCounts(tx);

        expect(after.paid).toBe(before.paid + 2);
        expect(after.failed).toBe(before.failed + 1);
        /* "Free" is a paid order for nothing, not a status of its own,
           so it is counted inside paid as well as on its own tab. */
        expect(after.free).toBe(before.free + 1);
      });
    });

    it('counts a part refund as refunded, not as takings', async () => {
      await inSnapshot(async (tx) => {
        await makeOrder(tx, 'part', 'partially_refunded', 2900);

        const { rows } = await readOrders(tx, {
          view: 'refunded',
          query: `${PREFIX}part`,
          limit: 10,
          offset: 0,
        });

        /*
         * Somebody chasing refunds wants both kinds in front of them.
         * A part refund filed only under "paid" is the one a customer
         * phones about and nobody can find.
         */
        expect(rows).toHaveLength(1);
        expect(rows[0]?.status).toBe('partially_refunded');
      });
    });

    it('shows a paid order that cost nothing under Free', async () => {
      await inSnapshot(async (tx) => {
        const product = await makeProduct(tx, 'zero', 0);
        await makeOrder(tx, 'zero', 'paid', 0, [product]);
        await makeOrder(tx, 'nonzero', 'paid', 2900, [product]);

        const { rows } = await readOrders(tx, {
          view: 'free',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });

        const mine = rows.filter((row) => row.email.startsWith(PREFIX));

        expect(mine).toHaveLength(1);
        expect(mine[0]?.totalCents).toBe(0);
      });
    });

    it('shows only paid orders under Paid', async () => {
      await inSnapshot(async (tx) => {
        await makeOrder(tx, 'p-ok', 'paid', 2900);
        await makeOrder(tx, 'p-bad', 'failed', 2900);

        const { rows } = await readOrders(tx, {
          view: 'paid',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });

        const mine = rows.filter((row) => row.email.startsWith(PREFIX));

        expect(mine).toHaveLength(1);
        expect(mine[0]?.status).toBe('paid');
      });
    });

    it('shows only failed orders under Failed', async () => {
      await inSnapshot(async (tx) => {
        await makeOrder(tx, 'only-failed', 'failed', 2900);
        await makeOrder(tx, 'only-paid', 'paid', 2900);

        const { rows } = await readOrders(tx, {
          view: 'failed',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });

        const mine = rows.filter((row) => row.email.startsWith(PREFIX));

        expect(mine).toHaveLength(1);
        expect(mine[0]?.status).toBe('failed');
      });
    });
  });

  describe('search', () => {
    it('finds an order by the reference a customer quotes', async () => {
      await inSnapshot(async (tx) => {
        const number = await makeOrder(tx, 'ref', 'paid', 2900);

        const { rows } = await readOrders(tx, {
          view: 'all',
          query: `ISK-${number}`,
          limit: 10,
          offset: 0,
        });

        expect(rows).toHaveLength(1);
        expect(rows[0]?.number).toBe(number);
      });
    });

    it('treats a percent sign as a character, not a wildcard', async () => {
      await inSnapshot(async (tx) => {
        await makeOrder(tx, 'pct', 'paid', 2900);

        const { rows } = await readOrders(tx, {
          view: 'all',
          query: '%',
          limit: 10,
          offset: 0,
        });

        expect(rows).toHaveLength(0);
      });
    });

    it('reports the size of the whole match, not of the page', async () => {
      await inSnapshot(async (tx) => {
        await makeOrder(tx, 'pg-a', 'paid', 100);
        await makeOrder(tx, 'pg-b', 'paid', 100);
        await makeOrder(tx, 'pg-c', 'paid', 100);

        const { rows, total } = await readOrders(tx, {
          view: 'all',
          query: `${PREFIX}pg-`,
          limit: 2,
          offset: 0,
        });

        expect(rows).toHaveLength(2);
        expect(total).toBe(3);
      });
    });
  });

  describe('one order', () => {
    it('names the workbook when the order holds exactly one', async () => {
      await inSnapshot(async (tx) => {
        const product = await makeProduct(tx, 'single', 2900);
        const number = await makeOrder(tx, 'single', 'paid', 2900, [product]);

        const detail = await readOrderDetail(tx, number);

        /*
         * This is the assertion that would have caught the unqualified
         * column: the subquery returns nothing silently, so the title
         * would simply be absent and the panel would look merely empty.
         */
        expect(detail?.productTitle).toBe(`${PREFIX}single workbook`);
        expect(detail?.itemCount).toBe(1);
        expect(detail?.lines).toHaveLength(1);
      });
    });

    it('counts the items instead of naming one when there are several', async () => {
      await inSnapshot(async (tx) => {
        const one = await makeProduct(tx, 'multi-a', 1000);
        const two = await makeProduct(tx, 'multi-b', 2000);
        const number = await makeOrder(tx, 'multi', 'paid', 3000, [one, two]);

        const detail = await readOrderDetail(tx, number);

        expect(detail?.itemCount).toBe(2);
        expect(detail?.lines).toHaveLength(2);
      });
    });

    it('returns null for a reference that is not there', async () => {
      await inSnapshot(async (tx) => {
        expect(await readOrderDetail(tx, 999_999_999)).toBeNull();
      });
    });
  });
});
