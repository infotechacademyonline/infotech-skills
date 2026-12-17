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
  type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
  title: string;
  status: string;
  isFree: boolean;
  includesAnswerSheet: boolean;
  thumbnailKey: string | null;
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
  answerSheetFilename: string | null;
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
          type: products.type,
          title: products.title,
          status: products.status,
          isFree: products.isFree,
          includesAnswerSheet: products.includesAnswerSheet,
          thumbnailKey: products.thumbnailKey,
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
          products.type,
          products.title,
          products.status,
          products.isFree,
          products.includesAnswerSheet,
          products.thumbnailKey,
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
          type: products.type,
          title: products.title,
          subtitle: products.subtitle,
          level: products.level,
          status: products.status,
          isFree: products.isFree,
          includesAnswerSheet: products.includesAnswerSheet,
          thumbnailKey: products.thumbnailKey,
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
          answerSheetFilename: productVersions.answerSheetFilename,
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

    async updateDetails(
      productId: string,
      values: {
        title: string;
        slug: string;
        type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
        subtitle: string | null;
        level:
          | 'beginner'
          | 'beginner_intermediate'
          | 'intermediate'
          | 'all_levels';
        isFree: boolean;
        includesAnswerSheet: boolean;
        amountCents: number | null;
      },
    ): Promise<void> {
      await db.transaction(async (tx) => {
        await tx
          .update(products)
          .set({
            title: values.title,
            slug: values.slug,
            type: values.type,
            subtitle: values.subtitle,
            level: values.level,
            isFree: values.isFree,
            includesAnswerSheet: values.includesAnswerSheet,
          })
          .where(eq(products.id, productId));
        if (values.isFree || values.amountCents === null) {
          await tx
            .update(prices)
            .set({ active: false })
            .where(eq(prices.productId, productId));
        } else {
          await tx
            .update(prices)
            .set({ active: false })
            .where(eq(prices.productId, productId));
          await tx.insert(prices).values({
            productId,
            amountCents: values.amountCents,
            currency: 'USD',
            interval: 'one_time',
            active: true,
          });
        }
      });
    },

    async create(values: {
      title: string;
      slug: string;
      type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
      subtitle: string | null;
      level:
        | 'beginner'
        | 'beginner_intermediate'
        | 'intermediate'
        | 'all_levels';
      isFree: boolean;
      includesAnswerSheet: boolean;
      amountCents: number | null;
    }): Promise<{ id: string; slug: string }> {
      return db.transaction(async (tx) => {
        const [product] = await tx
          .insert(products)
          .values({
            title: values.title,
            slug: values.slug,
            type: values.type,
            subtitle: values.subtitle,
            level: values.level,
            isFree: values.isFree,
            includesAnswerSheet: values.includesAnswerSheet,
            status: 'draft',
          })
          .returning({ id: products.id, slug: products.slug });
        if (!product) throw new Error('Product was not created');
        if (!values.isFree && values.amountCents !== null)
          await tx.insert(prices).values({
            productId: product.id,
            amountCents: values.amountCents,
            currency: 'USD',
            interval: 'one_time',
            active: true,
          });
        return product;
      });
    },

    async setStatus(productId: string, status: string) {
      await db
        .update(products)
        .set({ status: status as 'draft' | 'published' | 'archived' })
        .where(eq(products.id, productId));
    },

    async setThumbnailKey(productId: string, key: string): Promise<void> {
      await db
        .update(products)
        .set({ thumbnailKey: key })
        .where(eq(products.id, productId));
    },

    /**
     * Point a product at a different file.
     *
     * The order of these three statements is not a style choice, and I
     * got it wrong first time. There is a PARTIAL UNIQUE INDEX on
     * product_versions - `unique (product_id) where is_current` - so a
     * product may have at most one current version, enforced by
     * Postgres rather than by us remembering.
     *
     * My first attempt promoted the new version before demoting the old
     * one, reasoning that the reverse leaves an instant with no current
     * version at all. That instant cannot happen inside a transaction,
     * and the order I chose cannot happen at all: promoting first means
     * two current rows exist at once, and the index rejects the
     * statement outright. Only a real database says so - a mocked
     * repository has no indexes - which is why this was found by the
     * integration test and not by the thirty-eight unit tests above it.
     *
     * So: check ownership FIRST, then demote, then promote. The check
     * before the demote is what the original worry was really about. A
     * version id belonging to another product is rejected while this
     * product still has its current version intact, rather than after
     * it has been cleared.
     */
    async makeVersionCurrent(
      productId: string,
      versionId: string,
    ): Promise<number> {
      return db.transaction(async (tx) => {
        const [target] = await tx
          .select({ id: productVersions.id })
          .from(productVersions)
          .where(
            and(
              eq(productVersions.id, versionId),
              eq(productVersions.productId, productId),
            ),
          )
          .limit(1);

        /* Not this product's version. Nothing has been touched yet, and
           nothing will be. */
        if (!target) return 0;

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

        const promoted = await tx
          .update(productVersions)
          .set({ isCurrent: true, publishedAt: new Date() })
          .where(eq(productVersions.id, versionId))
          .returning({ id: productVersions.id });

        return promoted.length;
      });
    },
  };
}

export type AdminProductsRepository = ReturnType<
  typeof createAdminProductsRepository
>;
