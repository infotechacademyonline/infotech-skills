/**
 * members.integration.test.ts
 * The role writes, against real PostgreSQL.
 *
 * Why not mock it: the two claims worth testing here are claims ABOUT
 * the database, not about TypeScript. "setRole only writes over the role
 * I read" is a WHERE clause - a mock would report whatever it was told
 * to. And "countOwners is right" is a question only a table can answer.
 *
 * The lost-update case below is the whole reason setRole takes an
 * `expecting` argument, and it cannot be reproduced without two real
 * writes against one real row.
 *
 * Isolation: fixtures are prefixed `zz-mem-` and every assertion is
 * scoped to them.
 */
import { existsSync } from 'node:fs';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { users } from '@/db/schema';
import { createMembersRepository } from './members';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const PREFIX = 'zz-mem-';
const ALICE = `${PREFIX}alice@example.test`;
const BOB = `${PREFIX}bob@example.test`;

const describeIfDb = DATABASE_URL ? describe : describe.skip;

describeIfDb('members repository - roles against real Postgres', () => {
  let db: Db;
  let close: () => Promise<void>;
  let repository: ReturnType<typeof createMembersRepository>;

  async function cleanUp() {
    await db.delete(users).where(inArray(users.email, [ALICE, BOB]));
  }

  async function makeUser(email: string, role: 'customer' | 'owner' | 'admin') {
    const [row] = await db
      .insert(users)
      .values({ email, name: email, emailVerified: true, role })
      .returning({ id: users.id });

    if (!row) throw new Error(`could not create ${email}`);
    return row.id;
  }

  beforeAll(async () => {
    const client = createDbClient(DATABASE_URL as string);
    db = client.db;
    close = () => client.sql.end();
    await cleanUp();
  });

  afterAll(async () => {
    await cleanUp();
    await close();
  });

  it('writes the new role when the expected one is still there', async () => {
    const id = await makeUser(ALICE, 'customer');
    repository = createMembersRepository(db);

    const moved = await repository.setRole({
      userId: id,
      nextRole: 'editor',
      expecting: 'customer',
    });

    expect(moved).toBe(1);

    const [row] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, id));
    expect(row?.role).toBe('editor');

    await cleanUp();
  });

  it('refuses to write over a role that changed underneath it', async () => {
    /*
     * The lost update, reproduced.
     *
     * Two members of staff open the same person. The first promotes them
     * to admin. The second, still looking at a page that says 'customer',
     * demotes them to support. Without the expecting clause the second
     * write lands on top of a decision it never saw, and the role that
     * was actually approved is not the one in the table.
     */
    const id = await makeUser(BOB, 'customer');
    repository = createMembersRepository(db);

    const first = await repository.setRole({
      userId: id,
      nextRole: 'admin',
      expecting: 'customer',
    });
    expect(first).toBe(1);

    const second = await repository.setRole({
      userId: id,
      nextRole: 'support',
      expecting: 'customer',
    });

    /* Nothing moved, which is how the caller knows to stop and reload
       rather than report a success that did not happen. */
    expect(second).toBe(0);

    const [row] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, id));
    expect(row?.role).toBe('admin');

    await cleanUp();
  });

  it('counts owners, and notices one appearing', async () => {
    repository = createMembersRepository(db);

    const before = await repository.countOwners();

    await makeUser(ALICE, 'owner');
    const after = await repository.countOwners();

    /*
     * Relative, not absolute. The dev database has whatever staff
     * somebody made last week in it, and a test that asserts "exactly
     * one owner" fails for a reason that has nothing to do with the
     * code.
     */
    expect(after).toBe(before + 1);

    await cleanUp();
    expect(await repository.countOwners()).toBe(before);
  });

  it('lists staff and leaves customers out of it', async () => {
    repository = createMembersRepository(db);

    await makeUser(ALICE, 'admin');
    await makeUser(BOB, 'customer');

    const staff = await repository.listStaff();
    const emails = staff.map((s) => s.email);

    expect(emails).toContain(ALICE);
    expect(emails).not.toContain(BOB);

    await cleanUp();
  });
});
