/**
 * series.integration.test.ts
 * The daily series, against real PostgreSQL.
 *
 * Mocking this would test nothing. Every claim is the database's:
 * generate_series produces the days, a LEFT join keeps the empty ones,
 * and `at time zone 'UTC'` decides which day an order belongs to. A stub
 * would agree with whatever shape I happened to expect.
 *
 * The case that matters is the quiet day. A plain `group by date` returns
 * only days that had an order, and plotting those evenly spaced turns two
 * sales three weeks apart into adjacent peaks - a line describing a
 * business that does not exist. So the assertions are about the ZEROES.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { orders, products, users } from '@/db/schema';
import { readRevenueSeries, readUserSpendSeries } from './series';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-series-';

/** Fixed, so "three days ago" is the same instant on every run. */
const NOW = new Date('2026-06-15T12:00:00.000Z');

class Rollback extends Error {}

describeIfDb('daily series - against real Postgres', () => {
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

  function daysBefore(n: number): Date {
    return new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);
  }

  function dayOf(n: number): string {
    return daysBefore(n).toISOString().slice(0, 10);
  }

  async function makeUser(tx: Db, tag: string): Promise<string> {
    const [row] = await tx
      .insert(users)
      .values({
        email: `${PREFIX}${tag}@example.test`,
        name: tag,
        emailVerified: true,
      })
      .returning({ id: users.id });

    if (!row) throw new Error('could not create a user');
    return row.id;
  }

  async function makeProduct(tx: Db): Promise<void> {
    await tx.insert(products).values({
      slug: `${PREFIX}book`,
      title: `${PREFIX}book`,
      level: 'beginner',
      status: 'published',
    });
  }

  async function makeOrder(
    tx: Db,
    userId: string,
    when: Date,
    cents: number,
    status: 'paid' | 'refunded' | 'pending' | 'partially_refunded' = 'paid',
  ): Promise<void> {
    await tx.insert(orders).values({
      userId,
      /* Orders keep their own copy of the address they were placed with. */
      email: `${PREFIX}buyer@example.test`,
      status,
      subtotalCents: cents,
      totalCents: cents,
      currency: 'USD',
      createdAt: when,
      /* The DB check orders_paid_has_payment insists on one. */
      ...(status === 'pending'
        ? {}
        : { stripePaymentIntentId: `pi_${PREFIX}${when.getTime()}_${cents}` }),
    });
  }

  it('returns one row per day, oldest first, ending today', async () => {
    await inSnapshot(async (tx) => {
      const series = await readRevenueSeries(tx, NOW, 30);

      expect(series).toHaveLength(30);
      expect(series[0]?.day).toBe('2026-05-17');
      expect(series.at(-1)?.day).toBe('2026-06-15');
    });
  });

  it('puts a zero in a quiet day rather than leaving it out', async () => {
    await inSnapshot(async (tx) => {
      const userId = await makeUser(tx, 'quiet');
      await makeProduct(tx);

      /* Two sales a fortnight apart, nothing in between. */
      await makeOrder(tx, userId, daysBefore(20), 5000);
      await makeOrder(tx, userId, daysBefore(6), 7000);

      const series = await readUserSpendSeries(tx, userId, NOW, 30);
      const byDay = new Map(series.map((point) => [point.day, point]));

      expect(series).toHaveLength(30);
      expect(byDay.get(dayOf(20))?.cents).toBe(5000);
      expect(byDay.get(dayOf(6))?.cents).toBe(7000);

      /*
       * The claim: every day between them exists and is zero. Without
       * generate_series and the LEFT join these rows simply would not be
       * there, and the chart would draw one continuous climb.
       */
      for (let n = 19; n > 6; n -= 1) {
        const point = byDay.get(dayOf(n));

        expect(point, `day ${dayOf(n)} is missing`).toBeDefined();
        expect(point?.cents).toBe(0);
        expect(point?.orders).toBe(0);
      }
    });
  });

  it('counts money kept, not money refunded', async () => {
    await inSnapshot(async (tx) => {
      const userId = await makeUser(tx, 'refund');
      await makeProduct(tx);
      const when = daysBefore(3);

      await makeOrder(tx, userId, when, 1000, 'paid');
      await makeOrder(tx, userId, when, 2000, 'partially_refunded');
      await makeOrder(tx, userId, when, 4000, 'refunded');
      await makeOrder(tx, userId, when, 8000, 'pending');

      const series = await readUserSpendSeries(tx, userId, NOW, 10);
      const day = series.find((point) => point.day === dayOf(3));

      /* paid + partially_refunded, and nothing else. */
      expect(day?.cents).toBe(3000);
      expect(day?.orders).toBe(2);
    });
  });

  it('keeps one person spending to themselves', async () => {
    await inSnapshot(async (tx) => {
      const mine = await makeUser(tx, 'mine');
      const theirs = await makeUser(tx, 'theirs');
      await makeProduct(tx);
      const when = daysBefore(2);

      await makeOrder(tx, mine, when, 1500);
      await makeOrder(tx, theirs, when, 9900);

      const series = await readUserSpendSeries(tx, mine, NOW, 10);
      const day = series.find((point) => point.day === dayOf(2));

      /*
       * The failure this guards against puts the whole shop's takings on
       * one customer's dashboard.
       */
      expect(day?.cents).toBe(1500);
    });
  });

  it('refuses to build an unbounded number of days', async () => {
    await inSnapshot(async (tx) => {
      expect(await readRevenueSeries(tx, NOW, 100_000)).toHaveLength(365);
      expect(await readRevenueSeries(tx, NOW, 0)).toHaveLength(1);
      expect(await readRevenueSeries(tx, NOW, -5)).toHaveLength(1);
    });
  });
});
