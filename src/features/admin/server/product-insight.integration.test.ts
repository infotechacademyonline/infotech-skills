/**
 * product-insight.integration.test.ts
 * The two side panels on a workbook's page, against real Postgres.
 *
 * Integration rather than mocked, because every claim here is about
 * SQL: a filtered aggregate, a distinct count across a join, and a
 * window that depends on now(). None of that is exercised by a fake.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import {
  auditEvents,
  orderItems,
  orders,
  prices,
  productReviews,
  products,
  users,
} from '@/db/schema';
import { readProductChanges, readProductStats } from './product-insight';

/* Importing @/db would validate the whole app environment - Stripe
   keys, mail, S3 - none of which these queries touch. The client takes
   a connection string and nothing else. */
if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-ins-';

let db: Db;
let close: () => Promise<void>;

class Rollback extends Error {}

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

/**
 * A product and the price it sells at.
 *
 * Both, because order_items.price_id is NOT NULL: a line has to point
 * at the exact price row it was sold at. Prices are append-only here,
 * so an old receipt still shows what the buyer actually paid after the
 * price changes.
 */
async function aProduct(
  tx: Db,
  name: string,
  cents = 2900,
): Promise<{ productId: string; priceId: string }> {
  const [row] = await tx
    .insert(products)
    .values({
      slug: `${PREFIX}${name}`,
      title: `ZZ ${name}`,
      level: 'beginner',
      status: 'published',
    })
    .returning({ id: products.id });

  const productId = row?.id as string;

  const [price] = await tx
    .insert(prices)
    .values({
      productId,
      amountCents: cents,
      currency: 'USD',
      interval: 'one_time',
      active: true,
    })
    .returning({ id: prices.id });

  return { productId, priceId: price?.id as string };
}

async function aBuyer(tx: Db, name: string): Promise<string> {
  const [row] = await tx
    .insert(users)
    .values({
      name: `ZZ ${name}`,
      email: `${PREFIX}${name}@example.test`,
      emailVerified: true,
    })
    .returning({ id: users.id });

  return row?.id as string;
}

async function anOrder(
  tx: Db,
  userId: string,
  item: { productId: string; priceId: string },
  status: 'paid' | 'failed' | 'pending' | 'refunded',
  cents: number,
  createdAt = new Date(),
): Promise<string> {
  const [order] = await tx
    .insert(orders)
    .values({
      userId,
      /* NOT NULL, and rightly so: a receipt has to have somewhere to
         go even after the account behind it is deleted. */
      email: `${PREFIX}order@example.test`,
      status,
      subtotalCents: cents,
      totalCents: cents,
      currency: 'USD',
      createdAt,
      /* The paid orders have to carry an intent or the table's own
         check constraint rejects them. */
      stripePaymentIntentId:
        status === 'paid' ? `pi_${PREFIX}${Math.random()}` : null,
    })
    .returning({ id: orders.id });

  const id = order?.id as string;

  await tx.insert(orderItems).values({
    orderId: id,
    productId: item.productId,
    priceId: item.priceId,
    unitAmountCents: cents,
  });

  return id;
}

describeIfDb('a workbook sales figures - against real Postgres', () => {
  it('counts what sold and what it earned', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'sold');
      const productId = product.productId;
      const buyer = await aBuyer(tx, 'buyer1');

      await anOrder(tx, buyer, product, 'paid', 2900);
      await anOrder(tx, buyer, product, 'paid', 2900);

      const stats = await readProductStats(tx, productId);

      expect(stats.sold).toBe(2);
      expect(stats.revenueCents).toBe(5800);
    });
  });

  it('leaves unpaid orders out of both figures', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'unpaid');
      const productId = product.productId;
      const buyer = await aBuyer(tx, 'buyer2');

      await anOrder(tx, buyer, product, 'pending', 2900);
      await anOrder(tx, buyer, product, 'failed', 2900);

      const stats = await readProductStats(tx, productId);

      /* A pending order is money that has not arrived. Counting it as
         revenue is how a dashboard ends up overstating the month. */
      expect(stats.sold).toBe(0);
      expect(stats.revenueCents).toBe(0);
    });
  });

  it('counts failed checkouts separately', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'failed');
      const productId = product.productId;
      const buyer = await aBuyer(tx, 'buyer3');

      await anOrder(tx, buyer, product, 'failed', 2900);
      await anOrder(tx, buyer, product, 'failed', 2900);
      await anOrder(tx, buyer, product, 'paid', 2900);

      const stats = await readProductStats(tx, productId);

      expect(stats.failedCheckouts).toBe(2);
      expect(stats.sold).toBe(1);
    });
  });

  it('ignores another workbook sales', async () => {
    await inSnapshot(async (tx) => {
      const mine = await aProduct(tx, 'mine');
      const theirs = await aProduct(tx, 'theirs');
      const buyer = await aBuyer(tx, 'buyer4');

      await anOrder(tx, buyer, theirs, 'paid', 9900);

      const stats = await readProductStats(tx, mine.productId);

      expect(stats.sold).toBe(0);
      expect(stats.revenueCents).toBe(0);
    });
  });

  it('looks back thirty days and no further', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'window');
      const productId = product.productId;
      const buyer = await aBuyer(tx, 'buyer5');

      const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      await anOrder(tx, buyer, product, 'paid', 2900, old);
      await anOrder(tx, buyer, product, 'paid', 1900);

      const stats = await readProductStats(tx, productId);

      /* The card says "Last 30 days". If it quietly counted everything
         ever sold, the figure would only ever go up and would stop
         meaning anything. */
      expect(stats.sold).toBe(1);
      expect(stats.revenueCents).toBe(1900);
    });
  });

  it('counts recent reviews', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'reviewed');
      const productId = product.productId;
      const reviewer = await aBuyer(tx, 'reviewer');

      await tx.insert(productReviews).values({
        userId: reviewer,
        productId,
        rating: 5,
        body: 'ZZ good',
        status: 'published',
      });

      const stats = await readProductStats(tx, productId);

      expect(stats.reviews).toBe(1);
    });
  });

  it('reports zeroes for a workbook nobody has bought', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'quiet');
      const productId = product.productId;

      expect(await readProductStats(tx, productId)).toEqual({
        sold: 0,
        revenueCents: 0,
        failedCheckouts: 0,
        reviews: 0,
      });
    });
  });
});

describeIfDb('a workbook recent changes - against real Postgres', () => {
  it('returns this workbook entries, newest first', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'changed');
      const productId = product.productId;

      await tx.insert(auditEvents).values([
        {
          actorEmail: `${PREFIX}a@example.test`,
          actorRole: 'admin',
          action: 'product.published',
          summary: 'ZZ product.published',
          subjectType: 'product',
          subjectId: productId,
          createdAt: new Date(Date.now() - 60_000),
        },
        {
          actorEmail: `${PREFIX}a@example.test`,
          actorRole: 'admin',
          action: 'product.updated',
          summary: 'ZZ product.updated',
          subjectType: 'product',
          subjectId: productId,
        },
      ]);

      const changes = await readProductChanges(tx, productId);

      expect(changes).toHaveLength(2);
      expect(changes[0]?.action).toBe('product.updated');
      expect(changes[1]?.action).toBe('product.published');
      /* The sentence, not the action name: everything in the
         catalogue is logged as product.updated, so the summary is the
         only part that says what actually changed. */
      expect(changes[0]?.summary).toBe('ZZ product.updated');
    });
  });

  it('does not mix in another workbook history', async () => {
    await inSnapshot(async (tx) => {
      const mine = await aProduct(tx, 'hist-mine');
      const theirs = await aProduct(tx, 'hist-theirs');

      await tx.insert(auditEvents).values({
        actorEmail: `${PREFIX}b@example.test`,
        actorRole: 'admin',
        action: 'product.updated',
        summary: 'ZZ product.updated',
        subjectType: 'product',
        subjectId: theirs.productId,
      });

      expect(await readProductChanges(tx, mine.productId)).toEqual([]);
    });
  });

  it('keeps the actor email after the account is gone', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'orphan');
      const productId = product.productId;
      const actor = await aBuyer(tx, 'leaver');

      await tx.insert(auditEvents).values({
        actorId: actor,
        actorEmail: `${PREFIX}leaver@example.test`,
        actorRole: 'editor',
        action: 'product.updated',
        summary: 'ZZ product.updated',
        subjectType: 'product',
        subjectId: productId,
      });

      await tx.delete(users).where(eq(users.id, actor));

      const [change] = await readProductChanges(tx, productId);

      /* The email is copied onto the row precisely so the record
         outlives the person who made it. */
      expect(change?.actorEmail).toBe(`${PREFIX}leaver@example.test`);
    });
  });

  it('honours the limit', async () => {
    await inSnapshot(async (tx) => {
      const product = await aProduct(tx, 'many');
      const productId = product.productId;

      await tx.insert(auditEvents).values(
        Array.from({ length: 8 }, (_, i) => ({
          actorEmail: `${PREFIX}c@example.test`,
          actorRole: 'admin',
          action: `product.updated.${i}`,
          summary: `ZZ change ${i}`,
          subjectType: 'product',
          subjectId: productId,
        })),
      );

      expect(await readProductChanges(tx, productId, 3)).toHaveLength(3);
    });
  });
});
