import 'server-only';

/**
 * admin/server/products.ts
 * The catalogue as staff manage it: what is for sale, and which file a
 * buyer actually receives.
 */
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { prices, products, productVersions } from '@/db/schema';

export interface ProductListRow {
  id: string;
  slug: string;
  title: string;
  status: string;
  isFree: boolean;
  amountCents: number | null;
  currency: string | null;
  versionCount: number;
  hasCurrentVersion: boolean;
}

export interface ProductVersionRow {
  id: string;
  versionLabel: string;
  isCurrent: boolean;
  pageCount: number | null;
  fileSizeBytes: number | null;
  changelog: string | null;
  publishedAt: Date | null;
  createdAt: Date;
}

export interface ProductDetail extends ProductListRow {
  subtitle: string | null;
  level: string;
  versions: ProductVersionRow[];
}

export function createAdminProductsRepository(db: Db) {
  /*
   * The active price, as a subquery rather than a join.
   *
   * A product can carry several price rows - an old one kept for
   * history, a new one in force - and joining them multiplies the
   * product row, which turns "list the catalogue" into "list the
   * catalogue once per price it has ever had".
   */
  const activePrice = db
    .select({
      productId: prices.productId,
      amountCents: prices.amountCents,
      currency: prices.currency,
    })
    .from(prices)
    .where(eq(prices.active, true))
    .as('active_price');

  return {
    async list(): Promise<ProductListRow[]> {
      const rows = await db
        .select({
          id: products.id,
          slug: products.slug,
          title: products.title,
          status: products.status,
          isFree: products.isFree,
          amountCents: activePrice.amountCents,
          currency: activePrice.currency,
          versionCount: count(productVersions.id),
          /*
           * Whether ANY version is current, worked out in SQL. A
           * product that is published with no current version is the
           * worst state in the shop - it can be bought and not
           * delivered - so the list has to be able to show it.
           */
          hasCurrentVersion: sql<boolean>`bool_or(coalesce(${productVersions.isCurrent}, false))`,
        })
        .from(products)
        .leftJoin(activePrice, eq(activePrice.productId, products.id))
        .leftJoin(productVersions, eq(productVersions.productId, products.id))
        .groupBy(
          products.id,
          products.slug,
          products.title,
          products.status,
          products.isFree,
          products.sortOrder,
          activePrice.amountCents,
          activePrice.currency,
        )
        .orderBy(products.sortOrder, products.title);

      return rows.map((row) => ({
        ...row,
        hasCurrentVersion: row.hasCurrentVersion ?? false,
      }));
    },

    async detail(slug: string): Promise<ProductDetail | null> {
      const [product] = await db
        .select({
          id: products.id,
          slug: products.slug,
          title: products.title,
          subtitle: products.subtitle,
          level: products.level,
          status: products.status,
          isFree: products.isFree,
          amountCents: activePrice.amountCents,
          currency: activePrice.currency,
        })
        .from(products)
        .leftJoin(activePrice, eq(activePrice.productId, products.id))
        .where(eq(products.slug, slug.trim().toLowerCase()))
        .limit(1);

      if (!product) return null;

      const versions = await db
        .select({
          id: productVersions.id,
          versionLabel: productVersions.versionLabel,
          isCurrent: productVersions.isCurrent,
          pageCount: productVersions.pageCount,
          fileSizeBytes: productVersions.fileSizeBytes,
          changelog: productVersions.changelog,
          publishedAt: productVersions.publishedAt,
          createdAt: productVersions.createdAt,
        })
        .from(productVersions)
        .where(eq(productVersions.productId, product.id))
        .orderBy(desc(productVersions.createdAt));

      return {
        ...product,
        versionCount: versions.length,
        hasCurrentVersion: versions.some((version) => version.isCurrent),
        versions,
      };
    },

    async setStatus(productId: string, status: string): Promise<void> {
      await db
        .update(products)
        .set({ status: status as 'draft' | 'published' | 'archived' })
        .where(eq(products.id, productId));
    },

    /**
     * Point a product at a different file.
     *
     * In one transaction, for the same reason `create` does it: between
     * demoting the old version and promoting the new one there is an
     * instant with NO current version, and a download arriving then
     * would find a published product it cannot serve. A transaction
     * means nobody can observe that instant.
     */
    async makeVersionCurrent(
      productId: string,
      versionId: string,
    ): Promise<number> {
      return db.transaction(async (tx) => {
        const promoted = await tx
          .update(productVersions)
          .set({ isCurrent: true, publishedAt: new Date() })
          .where(
            and(
              eq(productVersions.id, versionId),
              eq(productVersions.productId, productId),
            ),
          )
          .returning({ id: productVersions.id });

        /*
         * Nothing matched, so the version is not this product's. Return
         * without demoting anything: the alternative is a product left
         * with no current version because somebody pasted the wrong id.
         */
        if (promoted.length === 0) return 0;

        await tx
          .update(productVersions)
          .set({ isCurrent: false })
          .where(
            and(
              eq(productVersions.productId, productId),
              eq(productVersions.isCurrent, true),
              sql`${productVersions.id} <> ${versionId}`,
            ),
          );

        return promoted.length;
      });
    },
  };
}

export type AdminProductsRepository = ReturnType<
  typeof createAdminProductsRepository
>;
