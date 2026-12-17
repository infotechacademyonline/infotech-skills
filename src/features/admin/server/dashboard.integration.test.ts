/**
 * dashboard.integration.test.ts
 * The dashboard's queries, against real PostgreSQL.
 *
 * Several of these carry raw SQL fragments - a correlated subquery, a
 * derived table joined by hand, a FILTER pair. TypeScript checks none of
 * that: a misspelled column or a join written against the wrong alias
 * compiles perfectly and fails at the first request. A stub would agree
 * with whatever I wrote. So these run the statements.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import {
  readActivity,
  readCatalogueMix,
  readNavCounts,
  readNewCustomers,
  readRecentOrders,
  readWindowCounts,
} from './dashboard';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

describeIfDb('dashboard queries - against real Postgres', () => {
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

  it('reads recent orders with a number and an item count', async () => {
    const rows = await readRecentOrders(db, 5);

    expect(rows.length).toBeLessThanOrEqual(5);

    for (const row of rows) {
      /* The reference a human quotes. Starts at 10001, never null. */
      expect(row.number).toBeGreaterThanOrEqual(10001);
      expect(row.itemCount).toBeGreaterThanOrEqual(0);
      expect(typeof row.email).toBe('string');

      /*
       * The title is present only for a single-product order. With two
       * or more there is no honest single title to show.
       */
      if (row.itemCount === 1) {
        expect(row.productTitle).not.toBeNull();
      } else if (row.itemCount > 1) {
        expect(row.productTitle).toBeNull();
      }
    }
  });

  it('orders the recent list newest first', async () => {
    const rows = await readRecentOrders(db, 5);

    for (let i = 1; i < rows.length; i += 1) {
      const previous = rows[i - 1]?.createdAt.getTime() ?? 0;
      const current = rows[i]?.createdAt.getTime() ?? 0;

      expect(previous).toBeGreaterThanOrEqual(current);
    }
  });

  it('refuses to fetch an unbounded number of orders', async () => {
    /* A caller asking for everything should not get everything. */
    expect((await readRecentOrders(db, 10_000)).length).toBeLessThanOrEqual(50);
  });

  it('reads the activity feed', async () => {
    const rows = await readActivity(db, 4);

    expect(rows.length).toBeLessThanOrEqual(4);
    for (const row of rows) {
      expect(typeof row.action).toBe('string');
      expect(typeof row.summary).toBe('string');
      expect(typeof row.actorEmail).toBe('string');
    }
  });

  it('reads the catalogue mix, with the totals agreeing', async () => {
    const mix = await readCatalogueMix(db);

    expect(mix.total).toBeGreaterThanOrEqual(0);
    expect(mix.withFile).toBeLessThanOrEqual(mix.total);

    /*
     * paid + free can be less than the total: a product with no active
     * price at all is neither, it is unfinished. It must never exceed it.
     */
    expect(mix.paid + mix.free).toBeLessThanOrEqual(mix.total);

    for (const track of mix.tracks) {
      expect(track.count).toBeGreaterThan(0);
      expect(typeof track.name).toBe('string');
    }
  });

  it('counts new customers and returns a few faces for them', async () => {
    const since = new Date(Date.now() - 3650 * 24 * 60 * 60 * 1000);
    const result = await readNewCustomers(db, since, 3);

    expect(result.count).toBeGreaterThanOrEqual(0);
    expect(result.faces.length).toBeLessThanOrEqual(3);
    /* Never more faces than there are people. */
    expect(result.faces.length).toBeLessThanOrEqual(result.count);
  });

  it('counts only things somebody can act on, for the nav badges', async () => {
    const counts = await readNavCounts(db);

    expect(counts.productsNeedingFile).toBeGreaterThanOrEqual(0);
    expect(counts.ordersNeedingLook).toBeGreaterThanOrEqual(0);
    expect(counts.reviewsWaiting).toBeGreaterThanOrEqual(0);
  });

  it('splits the window into paid and failed', async () => {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const counts = await readWindowCounts(db, since);

    expect(counts.paidOrders).toBeGreaterThanOrEqual(0);
    expect(counts.failedOrders).toBeGreaterThanOrEqual(0);
  });
});
