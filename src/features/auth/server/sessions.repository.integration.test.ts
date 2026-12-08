/**
 * sessions.repository.integration.test.ts
 * The ownership boundary, against a real PostgreSQL database.
 *
 * One test here matters more than the rest: `tokenForOwnedSession` must
 * refuse to hand back a token belonging to somebody else. That function
 * is the only place in the codebase where a session token is read out of
 * the database on purpose, and the account page's "End session" button
 * passes it an id that arrived from a browser. If the userId were checked
 * loosely - or checked after the row was fetched - a crafted POST could
 * end a stranger's session, or worse, reveal that their session exists.
 *
 * A mock cannot test that, because the thing under test IS the WHERE
 * clause.
 */

import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { sessions as sessionsTable, users } from '@/db/schema';
import { createSessionsRepository } from './sessions.repository';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const OWNER = 'zz-sess-owner@example.test';
const STRANGER = 'zz-sess-stranger@example.test';

const hour = 60 * 60 * 1000;

describe.runIf(DATABASE_URL)('sessions against real Postgres', () => {
  let client: ReturnType<typeof createDbClient>;
  let db: Db;
  let repo: ReturnType<typeof createSessionsRepository>;
  let ownerId: string;
  let strangerId: string;

  beforeAll(async () => {
    client = createDbClient(DATABASE_URL as string);
    db = client.db;
    repo = createSessionsRepository(db);

    await cleanUp();

    const [owner] = await db
      .insert(users)
      .values({ email: OWNER, name: 'ZZ Owner' })
      .returning({ id: users.id });
    const [stranger] = await db
      .insert(users)
      .values({ email: STRANGER, name: 'ZZ Stranger' })
      .returning({ id: users.id });

    if (!owner || !stranger) throw new Error('fixtures were not created');
    ownerId = owner.id;
    strangerId = stranger.id;
  });

  beforeEach(async () => {
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, ownerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, strangerId));
  });

  afterAll(async () => {
    await cleanUp();
    await client.sql.end();
  });

  async function cleanUp() {
    for (const email of [OWNER, STRANGER]) {
      const rows = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email));
      for (const row of rows) {
        /* Sessions cascade with the user. */
        await db.delete(users).where(eq(users.id, row.id));
      }
    }
  }

  async function makeSession(
    userId: string,
    overrides: Partial<{
      token: string;
      expiresAt: Date;
      userAgent: string | null;
      ipAddress: string | null;
    }> = {},
  ) {
    const [row] = await db
      .insert(sessionsTable)
      .values({
        userId,
        token: overrides.token ?? `zz-token-${Math.random().toString(36)}`,
        expiresAt: overrides.expiresAt ?? new Date(Date.now() + 24 * hour),
        userAgent: overrides.userAgent ?? 'Mozilla/5.0 (Windows NT 10.0)',
        ipAddress: overrides.ipAddress ?? '203.0.113.5',
      })
      .returning({ id: sessionsTable.id, token: sessionsTable.token });

    if (!row) throw new Error('session fixture not created');
    return row;
  }

  describe('listForUser', () => {
    it('returns only this account’s sessions', async () => {
      await makeSession(ownerId);
      await makeSession(strangerId);

      const rows = await repo.listForUser(ownerId);
      expect(rows).toHaveLength(1);
    });

    /*
     * An expired session cannot sign anybody in, so listing it would only
     * invite somebody to "end" something that already ended.
     */
    it('leaves out sessions that have already expired', async () => {
      await makeSession(ownerId, { expiresAt: new Date(Date.now() - hour) });
      await makeSession(ownerId);

      const rows = await repo.listForUser(ownerId);
      expect(rows).toHaveLength(1);
    });

    /*
     * This asserts the shape of the SELECT, which is a security property
     * rather than a cosmetic one: the account page renders these rows, and
     * a `token` key appearing here would put a live credential into HTML.
     */
    it('never returns a token', async () => {
      await makeSession(ownerId);

      const [row] = await repo.listForUser(ownerId);
      expect(row).toBeDefined();
      expect(Object.keys(row as object)).not.toContain('token');
    });

    it('carries the detail a person needs to recognise a device', async () => {
      await makeSession(ownerId, {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X)',
        ipAddress: '198.51.100.7',
      });

      const [row] = await repo.listForUser(ownerId);
      expect(row).toMatchObject({
        ipAddress: '198.51.100.7',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X)',
      });
      expect(row?.createdAt).toBeInstanceOf(Date);
      expect(row?.expiresAt).toBeInstanceOf(Date);
    });
  });

  describe('tokenForOwnedSession', () => {
    it('returns the token for the owner', async () => {
      const made = await makeSession(ownerId, { token: 'zz-known-token' });

      expect(await repo.tokenForOwnedSession(ownerId, made.id)).toBe(
        'zz-known-token',
      );
    });

    /* The one that matters. */
    it('refuses a session belonging to somebody else', async () => {
      const theirs = await makeSession(strangerId, { token: 'zz-their-token' });

      expect(
        await repo.tokenForOwnedSession(ownerId, theirs.id),
      ).toBeUndefined();
    });

    it('returns nothing for an id that does not exist', async () => {
      expect(
        await repo.tokenForOwnedSession(
          ownerId,
          '00000000-0000-7000-8000-000000000000',
        ),
      ).toBeUndefined();
    });

    /*
     * An expired session is still THEIRS, so the token comes back. Ending
     * one is harmless, and refusing would make the "end session" button
     * fail silently in the window between expiry and cleanup.
     */
    it('still answers for the owner’s expired session', async () => {
      const old = await makeSession(ownerId, {
        token: 'zz-old-token',
        expiresAt: new Date(Date.now() - hour),
      });

      expect(await repo.tokenForOwnedSession(ownerId, old.id)).toBe(
        'zz-old-token',
      );
    });
  });

  describe('idForToken', () => {
    it('finds the session a token belongs to', async () => {
      const made = await makeSession(ownerId, { token: 'zz-current-token' });

      expect(await repo.idForToken(ownerId, 'zz-current-token')).toBe(made.id);
    });

    /*
     * Scoped by user as well as token. The token alone would be enough to
     * find the row, but adding the userId means a mix-up upstream cannot
     * mark somebody else's row as "this device".
     */
    it('will not match another account’s token', async () => {
      await makeSession(strangerId, { token: 'zz-stranger-token' });

      expect(
        await repo.idForToken(ownerId, 'zz-stranger-token'),
      ).toBeUndefined();
    });
  });
});
