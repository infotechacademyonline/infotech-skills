/**
 * people-board.integration.test.ts
 * The Users screen's queries, against real PostgreSQL.
 *
 * These run against a real database rather than a mock for one reason:
 * every figure on that screen comes from a correlated subquery, and a
 * correlated subquery that resolves a column against the wrong table
 * returns zero rows and RAISES NO ERROR. The catalogue summary shipped
 * with exactly that bug and the screen cheerfully reported nothing was
 * ready. A mock would have agreed with it.
 *
 * Each case runs inside a transaction that is rolled back, so the rows
 * never outlive the test.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import {
  entitlements,
  orderItems,
  orders,
  prices,
  products,
  productVersions,
  users,
} from '@/db/schema';
import {
  readPeople,
  readPeopleCounts,
  readPerson,
  readSignupCount,
} from './people-board';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-ppl-';

class Rollback extends Error {}

describeIfDb('the people board - against real Postgres', () => {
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

  async function makePerson(
    tx: Db,
    tag: string,
    role: 'customer' | 'owner' | 'admin' | 'editor' | 'support' = 'customer',
  ): Promise<string> {
    const [row] = await tx
      .insert(users)
      .values({
        name: `${PREFIX}${tag}`,
        email: `${PREFIX}${tag}@example.test`,
        emailVerified: true,
        role,
      })
      .returning({ id: users.id });

    return (row as { id: string }).id;
  }

  /** A product with one published version and an active price. */
  async function makeProduct(
    tx: Db,
    tag: string,
    amountCents: number,
  ): Promise<{ productId: string; priceId: string }> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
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

    return {
      productId,
      priceId: (price as { id: string }).id,
    };
  }

  async function makeOrder(
    tx: Db,
    userId: string,
    status: 'paid' | 'failed' | 'refunded' | 'pending',
    totalCents: number,
    item?: { productId: string; priceId: string },
  ): Promise<void> {
    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        email: `${PREFIX}buyer@example.test`,
        status,
        /* The table refuses a paid order with no payment behind it -
           "a paid order that nobody paid for is a reconciliation
           failure" - so the fixture has to satisfy that too. */
        stripePaymentIntentId:
          status === 'paid' ? `pi_${PREFIX}${Math.random()}` : null,
        subtotalCents: totalCents,
        totalCents,
        currency: 'USD',
      })
      .returning({ id: orders.id });

    if (item) {
      await tx.insert(orderItems).values({
        orderId: (order as { id: string }).id,
        productId: item.productId,
        priceId: item.priceId,
        quantity: 1,
        unitAmountCents: totalCents,
      });
    }
  }

  describe('what a person is counted as', () => {
    it('calls somebody who has paid a buyer', async () => {
      await inSnapshot(async (tx) => {
        const id = await makePerson(tx, 'paid');
        const { productId, priceId } = await makeProduct(tx, 'paid', 2900);
        await makeOrder(tx, id, 'paid', 2900, { productId, priceId });

        const { rows } = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}paid@`,
          limit: 10,
          offset: 0,
        });

        expect(rows).toHaveLength(1);
        expect(rows[0]?.access).toBe('buyer');
        expect(rows[0]?.spentCents).toBe(2900);
      });
    });

    it('tells you about a failed payment rather than the free workbook', async () => {
      await inSnapshot(async (tx) => {
        const id = await makePerson(tx, 'mixed');
        const { productId } = await makeProduct(tx, 'mixed', 0);

        /* Both things are true of this person at once. */
        await tx.insert(entitlements).values({
          userId: id,
          productId,
          access: 'download',
          source: 'manual',
        });
        await makeOrder(tx, id, 'failed', 2900);

        const { rows } = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}mixed@`,
          limit: 10,
          offset: 0,
        });

        /*
         * "Free" is true but useless. The failure is the one a human
         * has to act on, so it has to win - this assertion is the
         * whole reason accessOf checks failures before grants.
         */
        expect(rows[0]?.access).toBe('payment_failed');
      });
    });

    it('calls a granted workbook with no money free', async () => {
      await inSnapshot(async (tx) => {
        const id = await makePerson(tx, 'free');
        const { productId } = await makeProduct(tx, 'free', 0);
        await tx.insert(entitlements).values({
          userId: id,
          productId,
          access: 'download',
          source: 'manual',
        });

        const { rows } = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}free@`,
          limit: 10,
          offset: 0,
        });

        expect(rows[0]?.access).toBe('free');
        expect(rows[0]?.ownedCount).toBe(1);
      });
    });

    it('says plainly when somebody has nothing', async () => {
      await inSnapshot(async (tx) => {
        await makePerson(tx, 'empty');

        const { rows } = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}empty@`,
          limit: 10,
          offset: 0,
        });

        expect(rows[0]?.access).toBe('none');
        expect(rows[0]?.spentCents).toBe(0);
      });
    });

    it('marks staff as staff whatever they have bought', async () => {
      await inSnapshot(async (tx) => {
        const id = await makePerson(tx, 'staffer', 'editor');
        const { productId, priceId } = await makeProduct(tx, 'staffer', 2900);
        await makeOrder(tx, id, 'paid', 2900, { productId, priceId });

        const { rows } = await readPeople(tx, {
          view: 'staff',
          query: `${PREFIX}staffer@`,
          limit: 10,
          offset: 0,
        });

        expect(rows[0]?.access).toBe('member');
      });
    });
  });

  describe('money', () => {
    it('counts paid orders only, not failed or refunded ones', async () => {
      await inSnapshot(async (tx) => {
        const id = await makePerson(tx, 'money');
        const { productId, priceId } = await makeProduct(tx, 'money', 1000);

        await makeOrder(tx, id, 'paid', 1000, { productId, priceId });
        await makeOrder(tx, id, 'failed', 5000);
        await makeOrder(tx, id, 'refunded', 7000);
        await makeOrder(tx, id, 'pending', 9000);

        const { rows } = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}money@`,
          limit: 10,
          offset: 0,
        });

        /* A refund that still counted as spend would overstate what
           every customer is worth, on a screen support quotes from. */
        expect(rows[0]?.spentCents).toBe(1000);
      });
    });
  });

  describe('the tabs', () => {
    it('keeps staff out of Customers and customers out of Staff', async () => {
      await inSnapshot(async (tx) => {
        await makePerson(tx, 'cust');
        await makePerson(tx, 'adm', 'admin');

        const customers = await readPeople(tx, {
          view: 'customers',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });
        const staff = await readPeople(tx, {
          view: 'staff',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });

        const emails = (list: { email: string }[]) => list.map((r) => r.email);

        expect(emails(customers.rows)).toContain(`${PREFIX}cust@example.test`);
        expect(emails(customers.rows)).not.toContain(
          `${PREFIX}adm@example.test`,
        );
        expect(emails(staff.rows)).toContain(`${PREFIX}adm@example.test`);
      });
    });

    it('shows only people who have paid under Buyers', async () => {
      await inSnapshot(async (tx) => {
        const payer = await makePerson(tx, 'byr');
        const { productId, priceId } = await makeProduct(tx, 'byr', 2900);
        await makeOrder(tx, payer, 'paid', 2900, { productId, priceId });
        await makePerson(tx, 'nbyr');

        const { rows } = await readPeople(tx, {
          view: 'buyers',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });

        const emails = rows.map((row) => row.email);

        expect(emails).toContain(`${PREFIX}byr@example.test`);
        expect(emails).not.toContain(`${PREFIX}nbyr@example.test`);
      });
    });

    it('shows only people who own something under Members', async () => {
      await inSnapshot(async (tx) => {
        const holder = await makePerson(tx, 'mbr');
        const { productId } = await makeProduct(tx, 'mbr', 0);
        await tx.insert(entitlements).values({
          userId: holder,
          productId,
          access: 'download',
          source: 'manual',
        });
        await makePerson(tx, 'nmbr');

        const { rows } = await readPeople(tx, {
          view: 'members',
          query: PREFIX,
          limit: 50,
          offset: 0,
        });

        const emails = rows.map((row) => row.email);

        /* Owning something is what Members means here - not a paid
           membership, which the shop does not sell yet. */
        expect(emails).toContain(`${PREFIX}mbr@example.test`);
        expect(emails).not.toContain(`${PREFIX}nmbr@example.test`);
      });
    });

    it('counts the same way the tabs filter', async () => {
      await inSnapshot(async (tx) => {
        const before = await readPeopleCounts(tx);

        const buyer = await makePerson(tx, 'cb');
        const { productId, priceId } = await makeProduct(tx, 'cb', 2000);
        await makeOrder(tx, buyer, 'paid', 2000, { productId, priceId });
        await makePerson(tx, 'cs', 'support');

        const after = await readPeopleCounts(tx);

        /*
         * A pill that disagrees with the list under it is how a screen
         * starts lying quietly, so the counts and the filters have to
         * move together.
         */
        expect(after.customers).toBe(before.customers + 1);
        expect(after.staff).toBe(before.staff + 1);
        expect(after.buyers).toBe(before.buyers + 1);
      });
    });
  });

  describe('search', () => {
    it('finds a person by name as well as by email', async () => {
      await inSnapshot(async (tx) => {
        await makePerson(tx, 'findme');

        const byName = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}findme`,
          limit: 10,
          offset: 0,
        });

        expect(byName.rows).toHaveLength(1);
        expect(byName.total).toBe(1);
      });
    });

    it('treats a percent sign as a character, not a wildcard', async () => {
      await inSnapshot(async (tx) => {
        await makePerson(tx, 'literal');

        /* Unescaped, this would match every row and look to the user
           like the search box had been ignored. */
        const { rows } = await readPeople(tx, {
          view: 'customers',
          query: '%',
          limit: 10,
          offset: 0,
        });

        expect(rows).toHaveLength(0);
      });
    });

    it('reports the size of the whole match, not of the page', async () => {
      await inSnapshot(async (tx) => {
        await makePerson(tx, 'page-a');
        await makePerson(tx, 'page-b');
        await makePerson(tx, 'page-c');

        const { rows, total } = await readPeople(tx, {
          view: 'customers',
          query: `${PREFIX}page-`,
          limit: 2,
          offset: 0,
        });

        /* The pager says "2 of 3". If total counted the page it would
           say "2 of 2" and the third person would vanish. */
        expect(rows).toHaveLength(2);
        expect(total).toBe(3);
      });
    });
  });

  describe('one person', () => {
    it('lists what they own', async () => {
      await inSnapshot(async (tx) => {
        const id = await makePerson(tx, 'one');
        const { productId } = await makeProduct(tx, 'one', 2900);
        await tx.insert(entitlements).values({
          userId: id,
          productId,
          access: 'download',
          source: 'manual',
        });

        const person = await readPerson(tx, id);

        expect(person).not.toBeNull();
        expect(person?.email).toBe(`${PREFIX}one@example.test`);
        expect(person?.owned).toHaveLength(1);
        expect(person?.owned[0]?.title).toBe(`${PREFIX}one`);
      });
    });

    it('returns null for an id that is not there', async () => {
      await inSnapshot(async (tx) => {
        const person = await readPerson(
          tx,
          '01a264d6-06ba-735e-b731-000000000000',
        );

        expect(person).toBeNull();
      });
    });
  });

  describe('signups', () => {
    it('counts only people who joined after the date given', async () => {
      await inSnapshot(async (tx) => {
        const future = new Date(Date.now() + 86_400_000);
        const past = new Date(Date.now() - 86_400_000);

        await makePerson(tx, 'joined');

        expect(await readSignupCount(tx, future)).toBe(0);
        expect(await readSignupCount(tx, past)).toBeGreaterThan(0);
      });
    });
  });
});
