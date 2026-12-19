/**
 * plans.integration.test.ts
 * Membership plans and their prices, against real Postgres.
 *
 * The ones that matter here could not be written against a mock. That
 * a price must belong to exactly one of a workbook or a plan is a check
 * constraint; that a plan cannot have two live prices at once is a
 * partial unique index. Both are the database's promises, and a promise
 * nobody exercises is a comment with a syntax highlighter.
 *
 * The append-only test is the important one. If setPrice ever becomes
 * an UPDATE, every one of these still passes except that one.
 *
 * Everything runs inside a transaction that is always rolled back, the
 * same way nav-counts and catalogue-summary do it. The first draft of
 * this file committed its writes instead, and it raced: those other
 * suites delete the whole prices table inside their own transaction,
 * vitest runs files in parallel against one database, and the two
 * fought over the same rows often enough to fail about one run in
 * three. Rolling back means these tests leave nothing for anybody else
 * to trip over.
 */
import { existsSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { plans, prices } from '@/db/schema';
import { createPlansRepository, formatAmount } from './plans';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

/** Thrown to roll the snapshot back; never escapes inSnapshot. */
class Rollback extends Error {}

/** First row, or a loud failure - the migration guarantees it exists. */
function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected at least one ${what}`);
  return row;
}

describeIfDb('membership plans, against a real database', () => {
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

  /**
   * The name of the constraint that refused a write, or undefined if it
   * went through.
   *
   * The work runs in a nested transaction, which Postgres implements as
   * a savepoint: the failure rolls back to it and leaves the outer
   * snapshot usable, where a bare failed statement would poison the
   * whole transaction and every later assertion with it.
   *
   * It reports the constraint name rather than matching the message,
   * because drizzle wraps the driver's error - the message is only ever
   * "Failed query: insert into ...", which a regex would match for any
   * failure at all, including one caused by a typo in the test.
   */
  async function refusedBy(
    tx: Db,
    work: (inner: Db) => Promise<unknown>,
  ): Promise<string | undefined> {
    try {
      await tx.transaction(async (inner) => {
        await work(inner as unknown as Db);
      });
      return undefined;
    } catch (error) {
      const cause = (error as { cause?: { constraint_name?: string } }).cause;
      return cause?.constraint_name;
    }
  }

  it('finds the two plans the migration seeded, priced', async () => {
    await inSnapshot(async (tx) => {
      const all = await createPlansRepository(tx).list();

      expect(all.map((plan) => plan.slug)).toEqual(['monthly', 'yearly']);
      expect(all[0]).toMatchObject({
        name: 'Monthly',
        interval: 'month',
        amountCents: 1500,
        currency: 'USD',
      });
      expect(all[1]).toMatchObject({ interval: 'year', amountCents: 12_000 });
    });
  });

  it('changing a price keeps the old one, deactivated', async () => {
    await inSnapshot(async (tx) => {
      const repo = createPlansRepository(tx);
      const monthly = first(await repo.list(), 'plan');

      await repo.setPrice({
        planId: monthly.id,
        amountCents: 1800,
        interval: 'month',
      });

      const rows = await tx
        .select({ amountCents: prices.amountCents, active: prices.active })
        .from(prices)
        .where(eq(prices.planId, monthly.id));

      /* Two rows, not one: the history is the point. A subscription
         sold at the old price has to stay explicable at that price. */
      expect(rows).toHaveLength(2);
      expect(rows.filter((row) => row.active)).toEqual([
        { amountCents: 1800, active: true },
      ]);
      expect(rows.filter((row) => !row.active)).toEqual([
        { amountCents: 1500, active: false },
      ]);
    });
  });

  it('reads back only the live price', async () => {
    await inSnapshot(async (tx) => {
      const repo = createPlansRepository(tx);
      const monthly = first(await repo.list(), 'plan');

      await repo.setPrice({
        planId: monthly.id,
        amountCents: 1800,
        interval: 'month',
      });

      expect(first(await repo.list(), 'plan').amountCents).toBe(1800);
    });
  });

  it('refuses a price that belongs to nothing', async () => {
    await inSnapshot(async (tx) => {
      expect(
        await refusedBy(tx, (inner) =>
          inner.insert(prices).values({
            productId: null,
            planId: null,
            amountCents: 500,
            currency: 'USD',
            interval: 'month',
            active: false,
          }),
        ),
      ).toBe('prices_belong_to_one_thing');
    });
  });

  it('refuses a price that belongs to both a workbook and a plan', async () => {
    await inSnapshot(async (tx) => {
      const plan = first(await tx.select({ id: plans.id }).from(plans), 'plan');
      const products = await tx.execute<{ id: string }>(
        sql`select id from products limit 1`,
      );

      /* Returned early rather than failed when the database has no
         products: this test is about the constraint, not the fixtures. */
      const product = products[0];
      if (!product) return;

      expect(
        await refusedBy(tx, (inner) =>
          inner.insert(prices).values({
            productId: product.id,
            planId: plan.id,
            amountCents: 500,
            currency: 'USD',
            interval: 'month',
            active: false,
          }),
        ),
      ).toBe('prices_belong_to_one_thing');
    });
  });

  it('refuses two live prices for one plan', async () => {
    await inSnapshot(async (tx) => {
      const monthly = first(await createPlansRepository(tx).list(), 'plan');

      expect(
        await refusedBy(tx, (inner) =>
          inner.insert(prices).values({
            planId: monthly.id,
            productId: null,
            amountCents: 999,
            currency: 'USD',
            interval: 'month',
            active: true,
          }),
        ),
      ).toBe('prices_one_active_plan_idx');
    });
  });

  it('refuses a plan that bills once', async () => {
    await inSnapshot(async (tx) => {
      expect(
        await refusedBy(tx, (inner) =>
          inner.insert(plans).values({
            slug: 'zz-one-off',
            name: 'One off',
            interval: 'one_time',
          }),
        ),
      ).toBe('plans_interval_is_recurring');
    });
  });

  it('taking a plan off sale leaves its price alone', async () => {
    await inSnapshot(async (tx) => {
      const repo = createPlansRepository(tx);
      const monthly = first(await repo.list(), 'plan');

      await repo.setActive(monthly.id, false);

      const after = first(await repo.list(), 'plan');
      expect(after.isActive).toBe(false);
      /* The price survives, because withdrawing is not deleting - and
         because somebody still subscribed is still being charged it. */
      expect(after.amountCents).toBe(1500);
      expect(await repo.listActive()).toHaveLength(1);
    });
  });

  it('spots a plan on sale with no price', async () => {
    await inSnapshot(async (tx) => {
      const repo = createPlansRepository(tx);
      const monthly = first(await repo.list(), 'plan');

      await tx.delete(prices).where(eq(prices.planId, monthly.id));

      expect(await repo.listUnpriced()).toEqual(['monthly']);
    });
  });

  it('does not count a plan that is off sale as unpriced', async () => {
    await inSnapshot(async (tx) => {
      const repo = createPlansRepository(tx);
      const monthly = first(await repo.list(), 'plan');

      await tx.delete(prices).where(eq(prices.planId, monthly.id));
      await repo.setActive(monthly.id, false);

      expect(await repo.listUnpriced()).toEqual([]);
    });
  });

  it('leaves workbook prices untouched', async () => {
    await inSnapshot(async (tx) => {
      const countWorkbookPrices = async () =>
        (
          await tx
            .select({ id: prices.id })
            .from(prices)
            .where(sql`${prices.productId} is not null and ${prices.active}`)
        ).length;

      const before = await countWorkbookPrices();

      const repo = createPlansRepository(tx);
      await repo.setPrice({
        planId: first(await repo.list(), 'plan').id,
        amountCents: 2000,
        interval: 'month',
      });

      expect(await countWorkbookPrices()).toBe(before);
    });
  });
});

describe('formatting a plan price', () => {
  it('leaves the pennies off a whole amount', () => {
    /* "$15" reads as a price; "$15.00" reads as an invoice. */
    expect(formatAmount(1500)).toBe('$15');
    expect(formatAmount(12_000)).toBe('$120');
  });

  it('keeps them when there are any', () => {
    expect(formatAmount(1599)).toBe('$15.99');
  });
});
