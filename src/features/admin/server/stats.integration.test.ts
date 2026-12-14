/**
 * stats.integration.test.ts
 * The dashboard figures, against real PostgreSQL.
 *
 * Why not mock the database: every claim in stats.ts IS a claim about SQL.
 * "revenue counts only paid and partially_refunded", "a pending order older
 * than a day is stale", "published with no version row" - each one is a
 * WHERE clause, and a mocked db would cheerfully return whatever the test
 * told it to and prove nothing.
 *
 * This file exists because of a bug that typechecked perfectly and died on
 * the first real call: a Date interpolated into a raw sql`` template, which
 * postgres.js refuses to encode. `tsc` was green. Only a real query found
 * it. Nothing below would pass against a mock.
 *
 * Fixed clock
 * -----------
 * NOW is a literal and every fixture is placed relative to it, so "five
 * days ago" means the same thing on every run and in every timezone.
 * readAdminStats takes `now` as an argument precisely so a test can do
 * this instead of sleeping.
 *
 * Why every case runs inside a REPEATABLE READ transaction
 * -------------------------------------------------------
 * These figures are shop-wide: "how many published products have no file"
 * counts the whole table. So the tests measure a BEFORE and an AFTER and
 * assert on the difference, which is the part the code under test is
 * responsible for.
 *
 * A plain delta is not safe here. Ten other test files insert products,
 * orders and users, and vitest runs files in parallel against this one
 * database. The first version of this file did exactly that and failed
 * intermittently - caught locally, where `catalogue.published` moved by
 * three because products.integration.test.ts committed a row of its own
 * between the two reads.
 *
 * Under REPEATABLE READ the snapshot is fixed at the transaction's first
 * statement, so rows committed by anybody else after that are invisible.
 * The only thing that can move a number between the two reads is this
 * test's own writes, which is the claim being made.
 *
 * Rolling back at the end is also the cleanup: nothing created here is
 * ever committed, so there is no fixture to forget to delete.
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
import { readAdminStats } from './stats';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

const PREFIX = 'zz-stats-';

/** A fixed instant. Every fixture below is placed relative to this. */
const NOW = new Date('2026-06-15T12:00:00.000Z');

function daysBefore(days: number): Date {
  return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
}

function hoursBefore(hours: number): Date {
  return new Date(NOW.getTime() - hours * 60 * 60 * 1000);
}

/** Thrown to roll the transaction back once the assertions have run. */
class Rollback extends Error {}

describeIfDb('readAdminStats - against real Postgres', () => {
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

  /**
   * Run a case against a private snapshot of the database, then undo it.
   */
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
      /* Our own signal to undo. Anything else is a real failure. */
      if (!(error instanceof Rollback)) throw error;
    }
  }

  async function makeUser(
    tx: Db,
    suffix: string,
    role: 'customer' | 'support' | 'editor' | 'admin' | 'owner',
    createdAt: Date = daysBefore(90),
  ) {
    const email = `${PREFIX}${suffix}@example.test`;
    const [row] = await tx
      .insert(users)
      .values({ email, name: email, emailVerified: true, role, createdAt })
      .returning({ id: users.id });
    if (!row) throw new Error(`could not create ${email}`);
    return row.id;
  }

  async function makeProduct(
    tx: Db,
    suffix: string,
    status: 'draft' | 'published',
    opts: { withFile?: boolean; withStaleFileOnly?: boolean } = {},
  ) {
    const [row] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${suffix}`,
        title: `${PREFIX}${suffix}`,
        level: 'beginner',
        status,
      })
      .returning({ id: products.id });
    if (!row) throw new Error(`could not create product ${suffix}`);

    if (opts.withFile || opts.withStaleFileOnly) {
      await tx.insert(productVersions).values({
        productId: row.id,
        versionLabel: 'v1',
        storageKey: `${PREFIX}${suffix}.pdf`,
        /* withStaleFileOnly: a version row exists, but none is current. */
        isCurrent: opts.withFile === true,
      });
    }
    return row.id;
  }

  async function makePrice(tx: Db, productId: string, amountCents: number) {
    const [row] = await tx
      .insert(prices)
      .values({ productId, amountCents })
      .returning({ id: prices.id });
    if (!row) throw new Error('could not create price');
    return row.id;
  }

  async function makeOrder(
    tx: Db,
    opts: {
      suffix: string;
      status: 'pending' | 'paid' | 'failed' | 'refunded' | 'partially_refunded';
      totalCents: number;
      createdAt: Date;
      item?: { productId: string; priceId: string; quantity: number };
    },
  ) {
    const paid = opts.status === 'paid';
    const [row] = await tx
      .insert(orders)
      .values({
        email: `${PREFIX}${opts.suffix}@example.test`,
        status: opts.status,
        subtotalCents: opts.totalCents,
        discountCents: 0,
        taxCents: 0,
        totalCents: opts.totalCents,
        /* A paid order with no payment is refused by the database. */
        stripePaymentIntentId: paid ? `pi_${PREFIX}${opts.suffix}` : null,
        createdAt: opts.createdAt,
      })
      .returning({ id: orders.id });
    if (!row) throw new Error(`could not create order ${opts.suffix}`);

    if (opts.item) {
      await tx.insert(orderItems).values({
        orderId: row.id,
        productId: opts.item.productId,
        priceId: opts.item.priceId,
        unitAmountCents: Math.floor(opts.totalCents / opts.item.quantity),
        quantity: opts.item.quantity,
      });
    }
    return row.id;
  }

  it('returns a whole, well-shaped answer', async () => {
    const stats = await readAdminStats(db, NOW);

    expect(stats.currency).toMatch(/^[A-Z]{3}$/);
    expect(stats.revenue.current).toBeGreaterThanOrEqual(0);
    expect(stats.catalogue.published).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(stats.topProducts)).toBe(true);
    expect(Array.isArray(stats.staff)).toBe(true);
  });

  it('splits the rolling window at thirty days, not at the month', async () => {
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      await makeOrder(tx, {
        suffix: 'recent',
        status: 'paid',
        totalCents: 5000,
        createdAt: daysBefore(5),
      });
      await makeOrder(tx, {
        suffix: 'older',
        status: 'paid',
        totalCents: 300,
        createdAt: daysBefore(40),
      });

      const after = await readAdminStats(tx, NOW);

      /*
       * Five days ago is the current window; forty days ago is the one
       * before it. If these two ever landed in the same bucket, the trend
       * arrow on the dashboard would be comparing a period with itself.
       */
      expect(after.revenue.current - before.revenue.current).toBe(5000);
      expect(after.revenue.previous - before.revenue.previous).toBe(300);
      expect(after.paidOrders.current - before.paidOrders.current).toBe(1);
      expect(after.paidOrders.previous - before.paidOrders.previous).toBe(1);
    });
  });

  it('counts only money actually taken as revenue', async () => {
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      /* Took money. */
      await makeOrder(tx, {
        suffix: 'paid',
        status: 'paid',
        totalCents: 1000,
        createdAt: daysBefore(2),
      });
      /* Took money, then gave some back - still revenue, gross. */
      await makeOrder(tx, {
        suffix: 'partial',
        status: 'partially_refunded',
        totalCents: 400,
        createdAt: daysBefore(2),
      });
      /* Took nothing. */
      await makeOrder(tx, {
        suffix: 'failed',
        status: 'failed',
        totalCents: 9999,
        createdAt: daysBefore(2),
      });
      await makeOrder(tx, {
        suffix: 'pendingnow',
        status: 'pending',
        totalCents: 8888,
        createdAt: daysBefore(2),
      });

      const after = await readAdminStats(tx, NOW);

      /* 1000 + 400, and not a cent of the failed or pending orders. */
      expect(after.revenue.current - before.revenue.current).toBe(1400);
      expect(after.paidOrders.current - before.paidOrders.current).toBe(2);

      /* The failed one is not revenue, but it is somebody's problem. */
      expect(
        after.attention.failedPayments - before.attention.failedPayments,
      ).toBe(1);
    });
  });

  it('counts a refund as something to look at', async () => {
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      await makeOrder(tx, {
        suffix: 'refunded',
        status: 'refunded',
        totalCents: 700,
        createdAt: daysBefore(3),
      });

      const after = await readAdminStats(tx, NOW);

      expect(after.attention.refunds - before.attention.refunds).toBe(1);
      /* A full refund is not revenue. */
      expect(after.revenue.current - before.revenue.current).toBe(0);
    });
  });

  it('calls a pending order stale only after a day', async () => {
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      await makeOrder(tx, {
        suffix: 'abandoned',
        status: 'pending',
        totalCents: 100,
        createdAt: hoursBefore(48),
      });
      await makeOrder(tx, {
        suffix: 'inflight',
        status: 'pending',
        totalCents: 100,
        createdAt: hoursBefore(1),
      });

      const after = await readAdminStats(tx, NOW);

      /*
       * One of these two is a customer who walked away; the other may be
       * mid-checkout right now. Counting both would train staff to ignore
       * the number.
       */
      expect(after.attention.stalePending - before.attention.stalePending).toBe(
        1,
      );
    });
  });

  it('finds products on sale with nothing to download', async () => {
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      await makeProduct(tx, 'nofile', 'published');
      await makeProduct(tx, 'hasfile', 'published', { withFile: true });
      await makeProduct(tx, 'draftnofile', 'draft');

      const after = await readAdminStats(tx, NOW);

      /*
       * Only the published one with no file counts. A draft with no file
       * is simply unfinished; a PUBLISHED one is a customer paying for
       * nothing.
       */
      expect(
        after.attention.publishedWithoutFile -
          before.attention.publishedWithoutFile,
      ).toBe(1);

      expect(after.catalogue.published - before.catalogue.published).toBe(2);
      expect(after.catalogue.draft - before.catalogue.draft).toBe(1);
    });
  });

  it('counts a product whose only version is not the current one', async () => {
    /*
     * The case the first version of this query missed.
     *
     * A download is served from the version flagged isCurrent. A product
     * carrying version rows but none marked current delivers nothing - it
     * is exactly as broken as one with no file at all, and harder to spot,
     * because the product page looks populated.
     *
     * Asking only "does a version row exist" reported this as healthy,
     * which is worse than not counting at all: staff trust the number and
     * the customer still pays for nothing.
     */
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      await makeProduct(tx, 'stalefile', 'published', {
        withStaleFileOnly: true,
      });

      const after = await readAdminStats(tx, NOW);

      expect(
        after.attention.publishedWithoutFile -
          before.attention.publishedWithoutFile,
      ).toBe(1);
    });
  });

  it('ranks best sellers by revenue and reports units', async () => {
    await inSnapshot(async (tx) => {
      const cheap = await makeProduct(tx, 'cheap', 'published', {
        withFile: true,
      });
      const dear = await makeProduct(tx, 'dear', 'published', {
        withFile: true,
      });
      const cheapPrice = await makePrice(tx, cheap, 500);
      const dearPrice = await makePrice(tx, dear, 9000);

      /* Three cheap copies: 1500. One dear copy: 9000. */
      await makeOrder(tx, {
        suffix: 'cheapsale',
        status: 'paid',
        totalCents: 1500,
        createdAt: daysBefore(4),
        item: { productId: cheap, priceId: cheapPrice, quantity: 3 },
      });
      await makeOrder(tx, {
        suffix: 'dearsale',
        status: 'paid',
        totalCents: 9000,
        createdAt: daysBefore(4),
        item: { productId: dear, priceId: dearPrice, quantity: 1 },
      });

      const stats = await readAdminStats(tx, NOW);
      const mine = stats.topProducts.filter((p) => p.slug.startsWith(PREFIX));

      expect(mine).toHaveLength(2);
      /* Ordered by money, not by units - the cheap one sold three times. */
      expect(mine[0]?.slug).toBe(`${PREFIX}dear`);
      expect(mine[0]?.revenueCents).toBe(9000);
      expect(mine[0]?.units).toBe(1);
      expect(mine[1]?.slug).toBe(`${PREFIX}cheap`);
      expect(mine[1]?.revenueCents).toBe(1500);
      expect(mine[1]?.units).toBe(3);
    });
  });

  it('lists everyone who can open the panel, and nobody else', async () => {
    await inSnapshot(async (tx) => {
      await makeUser(tx, 'staffadmin', 'admin');
      await makeUser(tx, 'staffsupport', 'support');
      await makeUser(tx, 'justacustomer', 'customer');

      const stats = await readAdminStats(tx, NOW);
      const mine = stats.staff.filter((s) => s.email.startsWith(PREFIX));

      expect(mine.map((s) => s.role).sort()).toEqual(['admin', 'support']);
      expect(mine.some((s) => s.email.includes('justacustomer'))).toBe(false);
    });
  });

  it('counts new customers in the window they signed up in', async () => {
    await inSnapshot(async (tx) => {
      const before = await readAdminStats(tx, NOW);

      await makeUser(tx, 'newbie', 'customer', daysBefore(3));
      await makeUser(tx, 'oldtimer', 'customer', daysBefore(45));
      /* Older than both windows: counted in neither. */
      await makeUser(tx, 'ancient', 'customer', daysBefore(400));

      const after = await readAdminStats(tx, NOW);

      expect(after.newCustomers.current - before.newCustomers.current).toBe(1);
      expect(after.newCustomers.previous - before.newCustomers.previous).toBe(
        1,
      );
    });
  });

  it('honours the clock it is given', async () => {
    await inSnapshot(async (tx) => {
      await makeOrder(tx, {
        suffix: 'timeshift',
        status: 'paid',
        totalCents: 2500,
        createdAt: daysBefore(5),
      });

      const atNow = await readAdminStats(tx, NOW);
      /* Stand forty days later and the same order is in the PREVIOUS window. */
      const later = await readAdminStats(
        tx,
        new Date(NOW.getTime() + 40 * 24 * 60 * 60 * 1000),
      );

      expect(atNow.revenue.current).toBeGreaterThanOrEqual(2500);
      expect(later.revenue.previous).toBeGreaterThanOrEqual(2500);
    });
  });
});
