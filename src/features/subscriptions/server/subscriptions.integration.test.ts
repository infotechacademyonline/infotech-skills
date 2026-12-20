/**
 * subscriptions.integration.test.ts
 * The membership record, against real Postgres.
 *
 * The upsert is the thing worth testing here, and it cannot be tested
 * against a mock: "a redelivered event changes nothing" is a claim
 * about ON CONFLICT, and "one live membership per person" is a claim
 * about a partial unique index. Both are promises the database makes
 * and neither is visible in the TypeScript.
 *
 * Rolls back, like the other integration suites: vitest runs files in
 * parallel against one database, and a suite that commits is a suite
 * that trips the others up.
 */
import { existsSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { plans, subscriptions, users } from '@/db/schema';
import { createSubscriptionsRepository } from './subscriptions.repository';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

class Rollback extends Error {}

function first<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (!row) throw new Error(`expected at least one ${what}`);
  return row;
}

describeIfDb('the membership record, against a real database', () => {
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

  /** The ids every test needs: a real person and a real plan. */
  async function fixtures(tx: Db) {
    const user = first(
      await tx.select({ id: users.id }).from(users).limit(1),
      'user',
    );
    const plan = first(
      await tx.select({ id: plans.id }).from(plans).limit(1),
      'plan',
    );
    return { userId: user.id, planId: plan.id };
  }

  function stripePayload(
    ids: { userId: string | null; planId: string },
    overrides: Partial<{
      status: 'active' | 'past_due' | 'canceled';
      currentPeriodEnd: Date | null;
      cancelAtPeriodEnd: boolean;
      stripeSubscriptionId: string;
    }> = {},
  ) {
    return {
      stripeSubscriptionId: 'sub_zz_test',
      stripeCustomerId: 'cus_zz_test',
      userId: ids.userId,
      planId: ids.planId,
      status: 'active' as const,
      currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
      cancelAtPeriodEnd: false,
      ...overrides,
    };
  }

  it('records a new subscription', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      const row = await repo.upsertFromStripe(stripePayload(ids));

      expect(row).toMatchObject({
        stripeSubscriptionId: 'sub_zz_test',
        status: 'active',
        cancelAtPeriodEnd: false,
      });
      expect(row.userId).toBe(ids.userId);
    });
  });

  it('a redelivered event changes nothing', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids));
      await repo.upsertFromStripe(stripePayload(ids));

      const rows = await tx
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(eq(subscriptions.stripeSubscriptionId, 'sub_zz_test'));

      /* One row, not two. Stripe redelivers; this is the whole reason
         the write is an upsert rather than an insert. */
      expect(rows).toHaveLength(1);
    });
  });

  it('moves the row to the status the latest event reports', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids));
      const after = await repo.upsertFromStripe(
        stripePayload(ids, { status: 'canceled', cancelAtPeriodEnd: true }),
      );

      expect(after.status).toBe('canceled');
      expect(after.cancelAtPeriodEnd).toBe(true);
    });
  });

  it('does not forget who it belongs to', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids));
      /* A later event that does not name the person - some do not. */
      const after = await repo.upsertFromStripe(
        stripePayload(
          { userId: null, planId: ids.planId },
          { status: 'past_due' },
        ),
      );

      /* The link we worked out at checkout must survive. Overwriting
         it with null would orphan a paying member's access. */
      expect(after.userId).toBe(ids.userId);
      expect(after.status).toBe('past_due');
    });
  });

  it('refuses a second live membership for one person', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids));

      let constraint: string | undefined;
      try {
        await tx.transaction(async (inner) => {
          await createSubscriptionsRepository(
            inner as unknown as Db,
          ).upsertFromStripe(
            stripePayload(ids, { stripeSubscriptionId: 'sub_zz_second' }),
          );
        });
      } catch (error) {
        constraint = (error as { cause?: { constraint_name?: string } }).cause
          ?.constraint_name;
      }

      /* Two live subscriptions is two monthly charges for one person
         who meant to buy one. */
      expect(constraint).toBe('subscriptions_one_live_per_user_idx');
    });
  });

  it('allows subscribing again after cancelling', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids, { status: 'canceled' }));
      const fresh = await repo.upsertFromStripe(
        stripePayload(ids, { stripeSubscriptionId: 'sub_zz_again' }),
      );

      expect(fresh.status).toBe('active');
    });
  });

  it('finds the live one and ignores the cancelled one', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids, { status: 'canceled' }));
      await repo.upsertFromStripe(
        stripePayload(ids, { stripeSubscriptionId: 'sub_zz_live' }),
      );

      const live = await repo.getLiveForUser(ids.userId);
      expect(live?.stripeSubscriptionId).toBe('sub_zz_live');
    });
  });

  it('counts a payment being retried as live', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids, { status: 'past_due' }));

      /* Access continues while Stripe retries; it stops when Stripe
         gives up and says unpaid or canceled. */
      expect(await repo.getLiveForUser(ids.userId)).not.toBeNull();
    });
  });

  it('reports nobody as a member when the membership has ended', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      await repo.upsertFromStripe(stripePayload(ids, { status: 'canceled' }));

      expect(await repo.getLiveForUser(ids.userId)).toBeNull();
    });
  });

  it('knows our plans from anything else', async () => {
    await inSnapshot(async (tx) => {
      const ids = await fixtures(tx);
      const repo = createSubscriptionsRepository(tx);

      expect(await repo.planExists(ids.planId)).toBe(true);
      expect(
        await repo.planExists('00000000-0000-0000-0000-000000000000'),
      ).toBe(false);
    });
  });

  it('lists only published workbooks members may read', async () => {
    await inSnapshot(async (tx) => {
      const productIds =
        await createSubscriptionsRepository(tx).listMemberProductIds();

      const counted = first(
        await tx.execute<{ expected: number }>(
          sql`select count(*)::int as expected from products
              where members_included and status = 'published'
                and deleted_at is null`,
        ),
        'count',
      );

      expect(productIds).toHaveLength(Number(counted.expected));
    });
  });

  it('leaves out a draft, so an unpublished workbook stays unread', async () => {
    await inSnapshot(async (tx) => {
      const repo = createSubscriptionsRepository(tx);
      const before = (await repo.listMemberProductIds()).length;

      /* Publishing is what puts a workbook in front of members; a
         draft reaching them would be the whole point of draft lost. */
      await tx.execute(
        sql`update products set status = 'draft'
            where id = (select id from products
                        where members_included and status = 'published'
                          and deleted_at is null limit 1)`,
      );

      expect(await repo.listMemberProductIds()).toHaveLength(before - 1);
    });
  });
});
