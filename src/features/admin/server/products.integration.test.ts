/**
 * products.integration.test.ts
 * Promoting a version, against real Postgres.
 *
 * Mocks can show that the action calls the repository. Only a database
 * can show that the swap is atomic and that it refuses to act on
 * another product's version - and that second one matters because
 * getting it wrong leaves a published workbook with no current version,
 * which means a customer who pays and receives nothing.
 */
import { existsSync } from 'node:fs';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { products, productVersions } from '@/db/schema';
import { createAdminProductsRepository } from './products';

/*
 * Each integration file loads this for itself, because vitest does not.
 * Leaving it out is not a loud failure - `describe.skipIf` simply skips
 * the whole suite and the run reports green, which is how this file
 * passed its first run having tested nothing at all.
 */
if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const SLUG = 'zz-admin-products';
const OTHER_SLUG = 'zz-admin-products-other';

let connection: ReturnType<typeof createDbClient> | undefined;
let db: Db;
let repository: ReturnType<typeof createAdminProductsRepository>;
let productId: string;
let otherProductId: string;
let v1: string;
let v2: string;
let otherVersionId: string;

describe.skipIf(!DATABASE_URL)(
  'the admin catalogue against real Postgres',
  () => {
    beforeAll(async () => {
      connection = createDbClient(DATABASE_URL as string, { max: 4 });
      db = connection.db;
      repository = createAdminProductsRepository(db);
    }, 60_000);

    afterAll(async () => {
      if (connection) {
        await db
          .delete(products)
          .where(inArray(products.slug, [SLUG, OTHER_SLUG]));
        await connection.sql.end();
      }
    }, 60_000);

    beforeEach(async () => {
      await db
        .delete(products)
        .where(inArray(products.slug, [SLUG, OTHER_SLUG]));

      const inserted = await db
        .insert(products)
        .values([
          {
            slug: SLUG,
            title: 'ZZ Admin Workbook',
            level: 'beginner',
            status: 'draft',
          },
          {
            slug: OTHER_SLUG,
            title: 'ZZ Other',
            level: 'beginner',
            status: 'draft',
          },
        ])
        .returning({ id: products.id, slug: products.slug });

      productId = inserted.find((row) => row.slug === SLUG)?.id as string;
      otherProductId = inserted.find((row) => row.slug === OTHER_SLUG)
        ?.id as string;

      const versions = await db
        .insert(productVersions)
        .values([
          {
            productId,
            versionLabel: '1.0',
            storageKey: 'zz/1.pdf',
            isCurrent: true,
            publishedAt: new Date(),
          },
          {
            productId,
            versionLabel: '2.0',
            storageKey: 'zz/2.pdf',
            isCurrent: false,
          },
          {
            productId: otherProductId,
            versionLabel: '9.0',
            storageKey: 'zz/9.pdf',
            isCurrent: true,
            publishedAt: new Date(),
          },
        ])
        .returning({
          id: productVersions.id,
          label: productVersions.versionLabel,
          productId: productVersions.productId,
        });

      v1 = versions.find((r) => r.label === '1.0')?.id as string;
      v2 = versions.find((r) => r.label === '2.0')?.id as string;
      otherVersionId = versions.find((r) => r.label === '9.0')?.id as string;
    }, 60_000);

    async function currentLabels(id: string): Promise<string[]> {
      const rows = await db
        .select({ label: productVersions.versionLabel })
        .from(productVersions)
        .where(
          and(
            eq(productVersions.productId, id),
            eq(productVersions.isCurrent, true),
          ),
        );

      return rows.map((row) => row.label).sort();
    }

    it('promotes one version and demotes the other, leaving exactly one', async () => {
      const moved = await repository.makeVersionCurrent(productId, v2);

      expect(moved).toBe(1);
      /* Exactly one. Two current versions is as broken as none - the
       download would pick whichever the query happened to return. */
      expect(await currentLabels(productId)).toEqual(['2.0']);
    }, 60_000);

    it('stamps publishedAt on the version it promotes', async () => {
      await repository.makeVersionCurrent(productId, v2);

      const [row] = await db
        .select({ publishedAt: productVersions.publishedAt })
        .from(productVersions)
        .where(eq(productVersions.id, v2));

      expect(row?.publishedAt).toBeInstanceOf(Date);
    }, 60_000);

    it('REFUSES another product\u2019s version, and demotes nothing', async () => {
      const moved = await repository.makeVersionCurrent(
        productId,
        otherVersionId,
      );

      expect(moved).toBe(0);
      /*
       * The important half is the second assertion. Demoting first and
       * discovering the id was wrong afterwards would leave this product
       * with NO current version - published, purchasable, undeliverable.
       */
      expect(await currentLabels(productId)).toEqual(['1.0']);
      expect(await currentLabels(otherProductId)).toEqual(['9.0']);
    }, 60_000);

    it('is a no-op when the version is already current', async () => {
      const moved = await repository.makeVersionCurrent(productId, v1);

      expect(moved).toBe(1);
      expect(await currentLabels(productId)).toEqual(['1.0']);
    }, 60_000);

    it('reports whether a product has a current version at all', async () => {
      await db
        .update(productVersions)
        .set({ isCurrent: false })
        .where(eq(productVersions.productId, productId));

      const detail = await repository.detail(SLUG);

      expect(detail?.hasCurrentVersion).toBe(false);
      expect(detail?.versionCount).toBe(2);
    }, 60_000);

    it('finds a product by slug regardless of how it was typed', async () => {
      const detail = await repository.detail('  ZZ-Admin-Products  ');

      expect(detail?.slug).toBe(SLUG);
    }, 60_000);

    it('lists each product once, not once per version', async () => {
      const listed = await repository.list();
      const mine = listed.filter((row) => row.slug === SLUG);

      /* The versions join multiplies rows unless it is grouped. Two
       versions must not become two products in the list. */
      expect(mine).toHaveLength(1);
      expect(mine[0]?.versionCount).toBe(2);
      expect(mine[0]?.hasCurrentVersion).toBe(true);
    }, 60_000);
  },
);

/* And a test that fails LOUDLY if the suite above skipped itself. */
describe('the admin catalogue integration suite', () => {
  it('has a database to run against', () => {
    expect(
      DATABASE_URL,
      'DATABASE_URL is unset, so the catalogue integration tests did not run',
    ).toBeTruthy();
  });
});
