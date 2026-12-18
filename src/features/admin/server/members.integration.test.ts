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
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

  async function makeUser(
    email: string,
    role: 'customer' | 'support' | 'editor' | 'admin' | 'owner',
  ) {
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

  /* Each case builds its own people, so the table starts empty of
     them: a leftover ALICE from the case before trips the unique
     address and the failure points at the wrong test. */
  beforeEach(async () => {
    await cleanUp();
    repository = createMembersRepository(db);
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

  describe('listUsers - the staff search box', () => {
    it('finds a person by email and by name alike', async () => {
      await makeUser(ALICE, 'customer');

      const byEmail = await repository.listUsers({ query: ALICE });
      const byName = await repository.listUsers({
        query: ALICE.slice(0, ALICE.indexOf('@')),
      });

      expect(byEmail.map((row) => row.email)).toContain(ALICE);
      expect(byName.map((row) => row.email)).toContain(ALICE);
    });

    it('ignores surrounding space, which a paste almost always carries', async () => {
      await makeUser(ALICE, 'customer');

      const rows = await repository.listUsers({ query: `  ${ALICE}  ` });

      expect(rows.map((row) => row.email)).toContain(ALICE);
    });

    it('lists people when the box is empty rather than nobody', async () => {
      await makeUser(ALICE, 'customer');

      /* An empty box means "show me the list", not "search for the
         empty string" - which would return nothing and read as a
         database with no users in it. */
      const rows = await repository.listUsers({ query: '   ' });

      expect(rows.length).toBeGreaterThan(0);
    });

    it('caps the page however large a limit is asked for', async () => {
      await makeUser(ALICE, 'customer');

      /*
       * The cap is what keeps this page a support tool rather than an
       * unbounded export of every customer's address.
       */
      const rows = await repository.listUsers({ limit: 10_000 });

      expect(rows.length).toBeLessThanOrEqual(100);
    });

    it('refuses a limit below one', async () => {
      await makeUser(ALICE, 'customer');

      /* limit 0 reaches Postgres as "return nothing". */
      const rows = await repository.listUsers({ limit: 0 });

      expect(rows).toHaveLength(1);
    });

    it('returns nothing for an address nobody has', async () => {
      const rows = await repository.listUsers({
        query: 'zz-mem-nobody-at-all@example.test',
      });

      expect(rows).toHaveLength(0);
    });
  });

  describe('findByEmail', () => {
    it('finds a member by their address', async () => {
      const id = await makeUser(ALICE, 'admin');
      repository = createMembersRepository(db);

      const found = await repository.findByEmail(ALICE);

      expect(found?.id).toBe(id);
      expect(found?.role).toBe('admin');

      await cleanUp();
    });

    it('ignores case and surrounding space', async () => {
      /*
       * Staff look people up by pasting an address out of an email, which
       * arrives with a capital letter and a trailing space more often than
       * not. Normalising here rather than at each call site is why the
       * lookup box does not need the person to tidy their clipboard.
       */
      await makeUser(ALICE, 'support');
      repository = createMembersRepository(db);

      const found = await repository.findByEmail(`  ${ALICE.toUpperCase()}  `);

      expect(found?.email).toBe(ALICE);

      await cleanUp();
    });

    it('returns nothing for an address nobody has', async () => {
      repository = createMembersRepository(db);

      expect(
        await repository.findByEmail(`${PREFIX}nobody@example.test`),
      ).toBeNull();
    });

    it('returns nothing for an empty address, without asking the database', async () => {
      /*
       * An empty box is not a search for the empty string.
       *
       * This one does NOT use the real connection, and that is the whole
       * point. Against a real database, deleting the guard changes
       * nothing observable: the query finds no row and the caller gets
       * null either way, so a test that only checks the answer passes on
       * code that still makes the round trip. Proven by mutation - the
       * guard was removed and the integration version stayed green.
       *
       * A connection that throws if it is touched is the only way to
       * state the actual claim: on an empty box we do not ask.
       */
      const refuses = {
        select() {
          throw new Error('the database was asked for an empty address');
        },
      } as unknown as Db;

      const guarded = createMembersRepository(refuses);

      expect(await guarded.findByEmail('')).toBeNull();
      expect(await guarded.findByEmail('    ')).toBeNull();
    });
  });
});
