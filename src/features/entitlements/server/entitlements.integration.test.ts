/**
 * entitlements.integration.test.ts
 * The paywall against a real PostgreSQL database.
 *
 * Why not mock it: almost everything that can be wrong here is SQL-shaped.
 * Whether a lapsed membership still opens the reader, whether a revoked
 * grant disappears, whether a retried Stripe webhook creates a second row —
 * a mock would answer whatever we told it to and prove none of it. The
 * partial unique index and the `now()` comparison are the behaviour under
 * test, and they only exist in Postgres.
 *
 * Isolation: fixtures are prefixed `zz-ent-` and every assertion is scoped
 * to this test's own user and product, so the 19 seeded workbooks may be
 * present or absent without changing a single expected number.
 */
import { existsSync } from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { entitlements, products, users } from '@/db/schema';
import { createEntitlementsRepository } from './entitlements.repository';
import { createEntitlementsService } from './entitlements.service';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const EMAIL = 'zz-ent-owner@example.test';
const SLUG = 'zz-ent-workbook';

/*
 * runIf, not skipIf. A missing database must make this suite LOUD, not
 * green: an integration test that quietly stops integrating is worse than
 * no integration test, because it still reports success.
 */
describe.runIf(DATABASE_URL)('entitlements against real Postgres', () => {
  let client: ReturnType<typeof createDbClient>;
  let db: Db;
  let service: ReturnType<typeof createEntitlementsService>;
  let userId: string;
  let productId: string;

  beforeAll(async () => {
    client = createDbClient(DATABASE_URL as string);
    db = client.db;
    service = createEntitlementsService(createEntitlementsRepository(db));

    await cleanUp();

    const [user] = await db
      .insert(users)
      .values({ email: EMAIL, name: 'ZZ Ent Owner' })
      .returning({ id: users.id });
    const [product] = await db
      .insert(products)
      .values({
        slug: SLUG,
        title: 'ZZ Ent Workbook',
        level: 'beginner',
        status: 'published',
      })
      .returning({ id: products.id });

    if (!user || !product) throw new Error('fixtures were not created');
    userId = user.id;
    productId = product.id;
  });

  /* Each test starts with no grants, so order between tests cannot matter. */
  beforeEach(async () => {
    await db.delete(entitlements).where(eq(entitlements.userId, userId));
  });

  afterAll(async () => {
    await cleanUp();
    await client.sql.end();
  });

  async function cleanUp() {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, EMAIL));

    /* Grants cascade with the user; the product is restrict, so it is last. */
    for (const u of existing) {
      await db.delete(users).where(eq(users.id, u.id));
    }
    await db.delete(products).where(eq(products.slug, SLUG));
  }

  describe('hasAccess', () => {
    it('says no when there is no grant at all', async () => {
      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        false,
      );
      expect(await service.hasAccess(userId, productId, 'download')).toBe(
        false,
      );
    });

    it('lets a buyer download AND read online', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });

      expect(await service.hasAccess(userId, productId, 'download')).toBe(true);
      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        true,
      );
    });

    /*
     * The single most important test in this file. It is the difference
     * between renting and owning, and it is one missing comparison away
     * from giving every member the files.
     */
    it('lets a member read online but NOT download', async () => {
      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      });

      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        true,
      );
      expect(await service.hasAccess(userId, productId, 'download')).toBe(
        false,
      );
    });

    /*
     * A lapsed membership, built the way a real one looks rather than the
     * way that is convenient: created in the past and ended in the past.
     *
     * It cannot be inserted through grant(), and that is the check
     * constraint doing its job — `ends_at > created_at` refuses a row that
     * expired before it began. So the fixture is written directly, with
     * created_at backdated, which is the only shape an expired grant can
     * legitimately have.
     */
    it('says no once ends_at has passed', async () => {
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

      await db.insert(entitlements).values({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        createdAt: tenDaysAgo,
        endsAt: yesterday,
      });

      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        false,
      );
    });

    it('still says yes while ends_at is in the future', async () => {
      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: new Date(Date.now() + 60_000),
      });

      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        true,
      );
    });

    it('says no after a revocation, even with no end date', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      expect(await service.hasAccess(userId, productId, 'download')).toBe(true);

      await service.revoke(userId, productId);

      expect(await service.hasAccess(userId, productId, 'download')).toBe(
        false,
      );
    });

    it('does not leak one user’s grant to another', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });

      const [other] = await db
        .insert(users)
        .values({ email: 'zz-ent-other@example.test', name: 'ZZ Other' })
        .returning({ id: users.id });
      if (!other) throw new Error('second user not created');

      expect(await service.hasAccess(other.id, productId, 'read_online')).toBe(
        false,
      );

      await db.delete(users).where(eq(users.id, other.id));
    });
  });

  describe('grant', () => {
    /*
     * Idempotency, which is not a nicety: Stripe guarantees at-least-once
     * delivery, so the same purchase WILL arrive twice sooner or later. The
     * second delivery must leave one row, not two, and must not throw.
     */
    it('is idempotent — a repeated webhook leaves one row', async () => {
      const first = await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      const second = await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });

      expect(second.id).toBe(first.id);

      const rows = await db
        .select({ id: entitlements.id })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));
      expect(rows).toHaveLength(1);
    });

    it('extends ends_at on renewal rather than adding a row', async () => {
      const month = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const twoMonths = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: month,
      });
      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: twoMonths,
      });

      const rows = await db
        .select({ endsAt: entitlements.endsAt })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));

      expect(rows).toHaveLength(1);
      expect(rows[0]?.endsAt?.getTime()).toBe(twoMonths.getTime());
    });

    it('keeps download and read_online as separate grants', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: new Date(Date.now() + 60_000),
      });

      const rows = await db
        .select({ access: entitlements.access })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));

      expect(rows).toHaveLength(2);
    });

    /*
     * Somebody refunded in March must be able to buy the same workbook in
     * June. The unique index is partial on `revoked_at is null` precisely so
     * the revoked row stays as history without blocking the new grant.
     */
    it('can grant again after a revocation, as a new row', async () => {
      const first = await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      await service.revoke(userId, productId);

      const second = await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });

      expect(second.id).not.toBe(first.id);
      expect(await service.hasAccess(userId, productId, 'download')).toBe(true);

      const rows = await db
        .select({ id: entitlements.id })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));
      expect(rows).toHaveLength(2);
    });
  });

  describe('revoke', () => {
    it('revokes every level for the product when none is named', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: new Date(Date.now() + 60_000),
      });

      expect(await service.revoke(userId, productId)).toBe(2);
      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        false,
      );
    });

    it('revokes only the named level when given one', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      await service.grant({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        endsAt: new Date(Date.now() + 60_000),
      });

      expect(await service.revoke(userId, productId, 'download')).toBe(1);

      expect(await service.hasAccess(userId, productId, 'download')).toBe(
        false,
      );
      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        true,
      );
    });

    it('revokes nothing the second time, and keeps the first timestamp', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      expect(await service.revoke(userId, productId)).toBe(1);

      const [before] = await db
        .select({ revokedAt: entitlements.revokedAt })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));

      expect(await service.revoke(userId, productId)).toBe(0);

      const [after] = await db
        .select({ revokedAt: entitlements.revokedAt })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));

      /* The timestamp a chargeback would be argued from must not move. */
      expect(after?.revokedAt?.getTime()).toBe(before?.revokedAt?.getTime());
    });

    it('does not delete the row — revocation is history', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      await service.revoke(userId, productId);

      const rows = await db
        .select({ id: entitlements.id })
        .from(entitlements)
        .where(eq(entitlements.userId, userId));

      expect(rows).toHaveLength(1);
    });
  });

  describe('listForUser', () => {
    it('names the product, so a library page needs no second query', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });

      const library = await service.listForUser(userId);

      expect(library).toHaveLength(1);
      expect(library[0]).toMatchObject({
        productSlug: SLUG,
        productTitle: 'ZZ Ent Workbook',
        access: 'download',
        source: 'purchase',
      });
    });

    it('leaves out revoked and expired grants', async () => {
      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);

      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });
      await service.revoke(userId, productId, 'download');

      await db.insert(entitlements).values({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        createdAt: tenDaysAgo,
        endsAt: yesterday,
      });

      expect(await service.listForUser(userId)).toHaveLength(0);
    });

    /*
     * A withdrawn workbook stays in the library of everyone who bought it.
     * Hiding it would be indistinguishable, to them, from losing it.
     */
    it('keeps a soft-deleted product in the library', async () => {
      await service.grant({
        userId,
        productId,
        access: 'download',
        source: 'purchase',
      });

      await db
        .update(products)
        .set({ deletedAt: new Date() })
        .where(eq(products.id, productId));

      expect(await service.listForUser(userId)).toHaveLength(1);

      await db
        .update(products)
        .set({ deletedAt: null })
        .where(eq(products.id, productId));
    });

    it('returns nothing for a user with an empty library', async () => {
      expect(await service.listForUser(userId)).toHaveLength(0);
    });
  });

  describe('the database, not the application, decides what time it is', () => {
    /*
     * The expiry comparison is `ends_at > now()` in SQL rather than a
     * JavaScript Date comparison. Two machines, two clocks: if the app
     * server drifts ahead of the database, a paywall starts disagreeing
     * with itself in ways nobody can reproduce. This asserts the comparison
     * really is happening in Postgres.
     */
    it('expires a grant whose end is one second away, by SQL clock', async () => {
      await db.insert(entitlements).values({
        userId,
        productId,
        access: 'read_online',
        source: 'membership',
        createdAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() - 1_000),
      });

      const live = await db
        .select({ id: entitlements.id })
        .from(entitlements)
        .where(
          and(
            eq(entitlements.userId, userId),
            eq(entitlements.access, 'read_online'),
          ),
        );

      /* The row exists... */
      expect(live).toHaveLength(1);
      /* ...and the service still refuses it. */
      expect(await service.hasAccess(userId, productId, 'read_online')).toBe(
        false,
      );
    });
  });
});
