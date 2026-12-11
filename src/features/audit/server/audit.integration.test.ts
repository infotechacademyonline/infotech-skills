/**
 * audit.integration.test.ts
 * The audit log against real PostgreSQL.
 *
 * Why not mock it: the central claim of this feature is not in the
 * TypeScript at all. "History cannot be rewritten" is a pair of triggers,
 * and a mock would happily report that an UPDATE was refused whether or
 * not the database refuses anything. The only way to know is to try it
 * against Postgres and watch it fail.
 *
 * Isolation: fixtures are prefixed `zz-aud-` and every assertion is scoped
 * to this test's own subject id.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { auditEvents, users } from '@/db/schema';
import { createAuditRepository } from './audit.repository';
import { createAuditService } from './audit.service';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const EMAIL = 'zz-aud-actor@example.test';
const SUBJECT = `zz-aud-${Date.now()}`;

/**
 * The trigger's message, wherever the driver put it.
 *
 * Drizzle wraps a Postgres error in its own "Failed query: ..." and hangs
 * the real one off `cause`. Asserting on the top-level message alone
 * passed for the wrong reason the first time this was written - it
 * matched nothing, and would have matched nothing just as happily if the
 * trigger had never fired.
 */
async function refusalFrom(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    const top = error instanceof Error ? error.message : String(error);
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : '';
    return `${top} ${cause}`;
  }

  throw new Error('That was allowed, and it should not have been.');
}

describe.runIf(DATABASE_URL)('the audit log against real Postgres', () => {
  let client: ReturnType<typeof createDbClient>;
  let db: Db;
  let service: ReturnType<typeof createAuditService>;
  let actorId: string;

  beforeAll(async () => {
    client = createDbClient(DATABASE_URL as string);
    db = client.db;
    service = createAuditService(createAuditRepository(db));

    await db.delete(users).where(eq(users.email, EMAIL));

    const [actor] = await db
      .insert(users)
      .values({
        email: EMAIL,
        name: 'Audit Fixture',
        emailVerified: true,
        role: 'editor',
      })
      .returning();

    actorId = actor?.id as string;
  }, 60_000);

  afterAll(async () => {
    /* The audit rows are deliberately NOT cleaned up: the triggers forbid
       deleting them, which is the whole point. Removing the user sets
       their actor_id to null and leaves the history standing - which is
       itself worth seeing. */
    await db.delete(users).where(eq(users.email, EMAIL));
    await client.sql.end();
  }, 60_000);

  it('records who did what, and when', async () => {
    const written = await service.record({
      actor: { id: actorId, email: EMAIL, role: 'editor' },
      action: 'version.published',
      subject: { type: 'version', id: SUBJECT },
      summary: 'Published 2.0 of the TRACE workbook',
      details: { versionLabel: '2.0', pageCount: 6 },
    });

    const [row] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.id, written.id));

    expect(row).toMatchObject({
      actorId,
      actorEmail: EMAIL,
      actorRole: 'editor',
      action: 'version.published',
      subjectType: 'version',
      subjectId: SUBJECT,
      summary: 'Published 2.0 of the TRACE workbook',
      details: { versionLabel: '2.0', pageCount: 6 },
    });
  }, 60_000);

  it('REFUSES an update, in the database, not in our code', async () => {
    const written = await service.record({
      actor: { id: actorId, email: EMAIL, role: 'editor' },
      action: 'order.refunded',
      subject: { type: 'order', id: SUBJECT },
      summary: 'Refunded in full',
    });

    /*
     * The claim this feature rests on. Someone with the application's
     * own credentials and a psql prompt cannot quietly change what the
     * log says they did.
     */
    expect(
      await refusalFrom(
        db
          .update(auditEvents)
          .set({ summary: 'Nothing happened here' })
          .where(eq(auditEvents.id, written.id)),
      ),
    ).toMatch(/append-only/i);
  }, 60_000);

  it('REFUSES a delete, for the same reason', async () => {
    const written = await service.record({
      actor: { id: actorId, email: EMAIL, role: 'editor' },
      action: 'entitlement.granted',
      subject: { type: 'entitlement', id: SUBJECT },
      summary: 'Granted access by hand',
    });

    expect(
      await refusalFrom(
        db.delete(auditEvents).where(eq(auditEvents.id, written.id)),
      ),
    ).toMatch(/append-only/i);

    /* And it is still there afterwards. */
    const [row] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.id, written.id));

    expect(row?.summary).toBe('Granted access by hand');
  }, 60_000);

  it('refuses a change dressed up as the foreign key letting go', async () => {
    const written = await service.record({
      actor: { id: actorId, email: EMAIL, role: 'editor' },
      action: 'product.updated',
      subject: { type: 'product', id: SUBJECT },
      summary: 'The real summary',
    });

    /*
     * The exception the trigger allows is narrow on purpose: actor_id
     * going to null, and nothing else moving. Nulling the pointer while
     * rewriting the story must still be refused, or the exception is a
     * way through.
     */
    expect(
      await refusalFrom(
        db
          .update(auditEvents)
          .set({ actorId: null, summary: 'A different story' })
          .where(eq(auditEvents.id, written.id)),
      ),
    ).toMatch(/append-only/i);
  }, 60_000);

  it('keeps the record when the person who did it is deleted', async () => {
    const written = await service.record({
      actor: { id: actorId, email: EMAIL, role: 'editor' },
      action: 'product.updated',
      subject: { type: 'product', id: SUBJECT },
      summary: 'Changed the title',
    });

    await db.delete(users).where(eq(users.email, EMAIL));

    const [row] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.id, written.id));

    /*
     * `set null`, not cascade. Deleting an account must not erase what
     * that account did - and the email copied at the time is what makes
     * the row still mean something.
     */
    expect(row?.actorId).toBeNull();
    expect(row?.actorEmail).toBe(EMAIL);
    expect(row?.actorRole).toBe('editor');
  }, 60_000);

  it('lists newest first, and says when there are more', async () => {
    const { events, more } = await service.list({
      limit: 2,
      subject: { type: 'order', id: SUBJECT },
    });

    expect(events.length).toBeLessThanOrEqual(2);
    expect(typeof more).toBe('boolean');

    const all = await service.list({ limit: 50 });
    const times = (all.events as { createdAt: Date }[]).map((e) =>
      e.createdAt.getTime(),
    );

    expect(times).toEqual([...times].sort((a, b) => b - a));
  }, 60_000);

  it('will not write a secret, even to a table nobody can clean', async () => {
    await expect(
      service.record({
        actor: { id: null, email: EMAIL, role: 'editor' },
        action: 'user.role-changed',
        subject: { type: 'user', id: SUBJECT },
        summary: 'Promoted to admin',
        details: { sessionToken: 'abc' },
      }),
    ).rejects.toThrow(/looks like a secret/i);

    const { events } = await service.list({
      limit: 50,
      subject: { type: 'user', id: SUBJECT },
    });

    /* Nothing was written. It could never have been removed if it had
       been - which is exactly why the check runs before the insert. */
    expect(events).toHaveLength(0);
  }, 60_000);
});

/* Also assert the suite is not quietly skipping itself. */
describe('the audit integration suite', () => {
  it('has a database to run against', () => {
    expect(
      DATABASE_URL,
      'DATABASE_URL is unset, so the audit integration tests did not run',
    ).toBeTruthy();
  });
});
