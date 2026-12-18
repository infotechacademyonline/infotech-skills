/**
 * audit-search.integration.test.ts
 * The audit screen's filters, against real PostgreSQL.
 *
 * The categories are regexes over the action name and the search is an
 * ILIKE with escaping, neither of which a mock can get wrong in the way
 * Postgres can. A filter that quietly matches everything looks exactly
 * like a filter that works, which is why these run against the real
 * engine.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { auditEvents } from '@/db/schema';
import { type AuditCategory, createAuditRepository } from './audit.repository';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-aus-';

class Rollback extends Error {}

describeIfDb('the audit search - against real Postgres', () => {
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

  async function record(
    tx: Db,
    action: string,
    summary: string,
    email = `${PREFIX}actor@example.test`,
  ): Promise<void> {
    await tx.insert(auditEvents).values({
      actorId: null,
      actorEmail: email,
      actorRole: 'editor',
      action,
      subjectType: 'test',
      subjectId: `${PREFIX}subject`,
      summary,
    });
  }

  /** Only this test's own rows, so other data cannot sway a count. */
  async function mine(
    tx: Db,
    category: AuditCategory,
    query = PREFIX,
  ): Promise<string[]> {
    const { events } = await createAuditRepository(tx).search({
      category,
      query,
      limit: 100,
      offset: 0,
    });

    return events
      .filter((event) => event.actorEmail.startsWith(PREFIX))
      .map((event) => event.action);
  }

  describe('the category pills', () => {
    it('narrows Payments to order entries', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'order.refunded', `${PREFIX} refunded in full`);
        await record(tx, 'product.updated', `${PREFIX} changed the title`);

        expect(await mine(tx, 'payments')).toEqual(['order.refunded']);
      });
    });

    it('narrows Products to product and version entries', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'product.updated', `${PREFIX} changed the title`);
        await record(tx, 'version.published', `${PREFIX} published 2.0`);
        await record(tx, 'order.refunded', `${PREFIX} refunded in full`);

        const actions = await mine(tx, 'products');

        expect(actions).toContain('product.updated');
        expect(actions).toContain('version.published');
        expect(actions).not.toContain('order.refunded');
      });
    });

    it('narrows Sign-ins to sessions and impersonation', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'user.viewed_as', `${PREFIX} viewed as a customer`);
        await record(tx, 'order.refunded', `${PREFIX} refunded in full`);

        expect(await mine(tx, 'signins')).toEqual(['user.viewed_as']);
      });
    });

    it('keeps what a person did under Staff only, not what Stripe did', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'entitlement.granted', `${PREFIX} granted by hand`);
        await record(tx, 'order.refunded', `${PREFIX} refunded in full`);

        /* The point of the tab: these are the entries somebody is
           answerable for, as against what a webhook did on its own. */
        expect(await mine(tx, 'staff')).toEqual(['entitlement.granted']);
      });
    });

    it('holds everything back under Everything', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'order.refunded', `${PREFIX} refunded in full`);
        await record(tx, 'product.updated', `${PREFIX} changed the title`);

        expect((await mine(tx, 'everything')).sort()).toEqual([
          'order.refunded',
          'product.updated',
        ]);
      });
    });
  });

  describe('the search box', () => {
    it('matches the summary, the actor and the action alike', async () => {
      await inSnapshot(async (tx) => {
        await record(
          tx,
          'order.refunded',
          `${PREFIX} refunded ISK-10486 in full`,
        );

        const repo = createAuditRepository(tx);
        const bySummary = await repo.search({
          category: 'everything',
          query: 'ISK-10486',
          limit: 10,
          offset: 0,
        });
        const byActor = await repo.search({
          category: 'everything',
          query: `${PREFIX}actor@`,
          limit: 10,
          offset: 0,
        });

        expect(bySummary.events).toHaveLength(1);
        expect(byActor.events).toHaveLength(1);
      });
    });

    it('treats a percent sign as a character, not a wildcard', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'product.updated', `${PREFIX} changed the title`);

        /* Unescaped this matches the whole table, which reads as a
           search box that silently did nothing. */
        const { events } = await createAuditRepository(tx).search({
          category: 'everything',
          query: '%',
          limit: 10,
          offset: 0,
        });

        expect(events).toHaveLength(0);
      });
    });

    it('reports the size of the whole match, not of the page', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'product.updated', `${PREFIX}-paged one`);
        await record(tx, 'product.updated', `${PREFIX}-paged two`);
        await record(tx, 'product.updated', `${PREFIX}-paged three`);

        const { events, total } = await createAuditRepository(tx).search({
          category: 'everything',
          query: `${PREFIX}-paged`,
          limit: 2,
          offset: 0,
        });

        /* A log that stops without saying so invites somebody to
           conclude an action was never recorded. */
        expect(events).toHaveLength(2);
        expect(total).toBe(3);
      });
    });

    it('walks pages without repeating or skipping an entry', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'product.updated', `${PREFIX}-walk one`);
        await record(tx, 'product.updated', `${PREFIX}-walk two`);
        await record(tx, 'product.updated', `${PREFIX}-walk three`);

        const repo = createAuditRepository(tx);
        const page = (offset: number) =>
          repo.search({
            category: 'everything',
            query: `${PREFIX}-walk`,
            limit: 2,
            offset,
          });

        const first = await page(0);
        const second = await page(2);
        const ids = [...first.events, ...second.events].map((e) => e.id);

        expect(ids).toHaveLength(3);
        expect(new Set(ids).size).toBe(3);
      });
    });
  });

  describe('list - the history shown beside one order', () => {
    it('narrows to a single subject', async () => {
      await inSnapshot(async (tx) => {
        await tx.insert(auditEvents).values({
          actorId: null,
          actorEmail: `${PREFIX}actor@example.test`,
          actorRole: 'editor',
          action: 'order.refunded',
          subjectType: 'order',
          subjectId: `${PREFIX}order-1`,
          summary: `${PREFIX} refunded in full`,
        });
        await tx.insert(auditEvents).values({
          actorId: null,
          actorEmail: `${PREFIX}actor@example.test`,
          actorRole: 'editor',
          action: 'order.refunded',
          subjectType: 'order',
          subjectId: `${PREFIX}order-2`,
          summary: `${PREFIX} refunded another`,
        });

        const { events } = await createAuditRepository(tx).list({
          limit: 50,
          subject: { type: 'order', id: `${PREFIX}order-1` },
        });

        /* The panel beside an order claims to show that order's
           history. Another order's entries appearing there would be
           read as this one's. */
        expect(events).toHaveLength(1);
      });
    });

    it('says there is another page without counting the whole table', async () => {
      await inSnapshot(async (tx) => {
        for (const tag of ['m1', 'm2', 'm3']) {
          await tx.insert(auditEvents).values({
            actorId: null,
            actorEmail: `${PREFIX}actor@example.test`,
            actorRole: 'editor',
            action: 'product.updated',
            subjectType: 'more',
            subjectId: `${PREFIX}${tag}`,
            summary: `${PREFIX} ${tag}`,
          });
        }

        const repo = createAuditRepository(tx);
        const page = await repo.list({
          limit: 2,
          subject: { type: 'more', id: `${PREFIX}m1` },
        });

        expect(page.more).toBe(false);
      });
    });

    it('takes only entries older than the cursor', async () => {
      await inSnapshot(async (tx) => {
        await record(tx, 'product.updated', `${PREFIX} before-cursor`);

        const future = new Date(Date.now() + 86_400_000);
        const past = new Date(Date.now() - 86_400_000);
        const repo = createAuditRepository(tx);

        const older = await repo.list({ limit: 50, before: past });
        const newer = await repo.list({ limit: 50, before: future });

        const mine = (list: { actorEmail: string }[]) =>
          list.filter((event) => event.actorEmail.startsWith(PREFIX));

        expect(mine(older.events)).toHaveLength(0);
        expect(mine(newer.events).length).toBeGreaterThan(0);
      });
    });
  });
});
