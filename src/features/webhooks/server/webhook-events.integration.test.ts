/**
 * webhook-events.integration.test.ts
 * The idempotency record, against a real PostgreSQL database.
 *
 * Why not a unit test: the only interesting claim this file makes is that
 * two simultaneous deliveries of one event cannot both be claimed, and
 * that is a property of `insert ... on conflict do nothing` running inside
 * Postgres. A fake would answer whatever we told it to and prove nothing
 * about the race it exists to prevent.
 *
 * Fixtures are prefixed `zz-hook-` and every assertion is scoped to this
 * test's own ids, so other rows may come and go without changing a number.
 */
import { existsSync } from 'node:fs';
import { eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { webhookEvents } from '@/db/schema';
import { createWebhookEventsRepository } from './webhook-events.repository';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const PREFIX = 'zz-hook-';

describe.skipIf(!DATABASE_URL)('webhook events against real Postgres', () => {
  let client: ReturnType<typeof createDbClient>;
  let db: Db;
  let repo: ReturnType<typeof createWebhookEventsRepository>;

  beforeAll(async () => {
    client = createDbClient(DATABASE_URL as string);
    db = client.db;
    repo = createWebhookEventsRepository(db);
    await cleanUp();
  });

  beforeEach(cleanUp);

  afterAll(async () => {
    await cleanUp();
    await client.sql.end();
  });

  async function cleanUp() {
    await db.delete(webhookEvents).where(like(webhookEvents.id, `${PREFIX}%`));
  }

  it('claims an event the first time and refuses the second', async () => {
    const id = `${PREFIX}evt-1`;

    expect(await repo.claim(id, 'checkout.session.completed')).toBe(true);
    expect(await repo.claim(id, 'checkout.session.completed')).toBe(false);
  });

  it('lets exactly one of two simultaneous claims win', async () => {
    const id = `${PREFIX}evt-race`;

    /*
     * The test this file exists for. Both calls are in flight at once, on
     * separate connections, which is what two containers handling two
     * deliveries of one event actually looks like. A `select` followed by
     * an `insert` would let both see "not there" and both proceed; one
     * statement cannot be interleaved that way.
     */
    const results = await Promise.all([
      repo.claim(id, 'checkout.session.completed'),
      repo.claim(id, 'checkout.session.completed'),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('is not processed merely because it was claimed', async () => {
    const id = `${PREFIX}evt-2`;
    await repo.claim(id, 'checkout.session.completed');

    /*
     * The distinction the whole self-healing design rests on. A claimed
     * row means somebody STARTED; only processed_at means they finished.
     * If this ever returned true, a delivery interrupted halfway would be
     * mistaken for a duplicate and the work silently abandoned.
     */
    expect(await repo.wasProcessed(id)).toBe(false);
  });

  it('is processed once the work is recorded as done', async () => {
    const id = `${PREFIX}evt-3`;
    await repo.claim(id, 'checkout.session.completed');
    await repo.markProcessed(id);

    expect(await repo.wasProcessed(id)).toBe(true);
  });

  it('keeps a failed event unprocessed, with its reason', async () => {
    const id = `${PREFIX}evt-4`;
    await repo.claim(id, 'checkout.session.completed');
    await repo.markFailed(id, 'no order carries this session yet');

    const row = await repo.findById(id);

    /*
     * processed_at stays null so the row remains in
     * `webhook_events_unprocessed_idx`, which is how a sweep finds it.
     * Setting it here would mean "done with this", the opposite of true.
     */
    expect(row?.processedAt).toBeNull();
    expect(row?.error).toBe('no order carries this session yet');
  });

  it('clears a stale error when a later attempt succeeds', async () => {
    const id = `${PREFIX}evt-5`;
    await repo.claim(id, 'checkout.session.completed');
    await repo.markFailed(id, 'database blinked');
    await repo.markProcessed(id);

    const row = await repo.findById(id);

    /* A succeeded event carrying an old error reads as a current problem. */
    expect(row?.error).toBeNull();
    expect(row?.processedAt).not.toBeNull();
  });

  it('truncates a very long failure message rather than refusing the write', async () => {
    const id = `${PREFIX}evt-6`;
    await repo.claim(id, 'checkout.session.completed');
    await repo.markFailed(id, 'x'.repeat(5000));

    const row = await repo.findById(id);

    /*
     * A stack trace from a deep failure can be enormous. Losing the tail
     * of a diagnostic is a nuisance; failing the bookkeeping write while
     * already handling an error would hide the original problem entirely.
     */
    expect(row?.error).toHaveLength(1000);
  });

  it('remembers the event type, so a sweep can tell what was missed', async () => {
    const id = `${PREFIX}evt-7`;
    await repo.claim(id, 'checkout.session.expired');

    expect((await repo.findById(id))?.type).toBe('checkout.session.expired');
  });

  it('returns null for an event it has never seen', async () => {
    expect(await repo.findById(`${PREFIX}never`)).toBeNull();
  });

  it('is not processed when it has never been seen at all', async () => {
    /*
     * The branch that decides a brand-new event is not a duplicate. If an
     * absent row answered true, the very first delivery of every event
     * would be skipped.
     */
    expect(await repo.wasProcessed(`${PREFIX}never`)).toBe(false);
  });

  it('stores Stripe ids verbatim, not as uuids', async () => {
    const id = `${PREFIX}evt_1Abc23DefGhIjKlMn`;
    await repo.claim(id, 'checkout.session.completed');

    const [row] = await db
      .select({ id: webhookEvents.id })
      .from(webhookEvents)
      .where(eq(webhookEvents.id, id));

    /*
     * The only non-uuidv7 primary key in the database, and deliberately
     * so: the id has to be exactly what Stripe sent, because that is what
     * makes it a usable idempotency key.
     */
    expect(row?.id).toBe(id);
  });
});
