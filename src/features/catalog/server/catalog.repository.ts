/**
 * catalog.repository.ts
 * Every database query the catalog makes, and nothing else.
 * Called by: catalog.service.ts only.
 *
 * The split from the service is not ceremony. This file knows about tables,
 * joins and SQL; it knows nothing about money formatting, what a "page" is,
 * or what the shop chooses to show. The service knows those and no SQL. When
 * a query is slow you come here; when a rule is wrong you go there.
 *
 * The repository is created with a database handle rather than importing
 * one, so a test can hand it a connection to a throwaway database without
 * the module reaching for the application's environment.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  prices,
  productMedia,
  products,
  productTracks,
  productVersions,
  tracks,
} from '@/db/schema';
import type { ShopFilters } from '../schemas';

/**
 * What makes a product visible to the public, in ONE place.
 *
 * Two conditions, and both are easy to forget. `deleted_at is null` because
 * products are soft-deleted so old orders stay explicable; miss it and
 * withdrawn workbooks reappear in the shop. `status = 'published'` because
 * editors work on drafts in the same table; miss it and unfinished copy goes
 * live.
 *
 * Written once and reused by every query below. The alternative — retyping
 * it per query — means the day someone adds a query and forgets, a draft
 * leaks, and nothing fails loudly.
 */
const isVisible = () =>
  and(isNull(products.deletedAt), eq(products.status, 'published'));

/** The one-time USD price row a shopper would pay. */
const activeUsdPrice = and(
  eq(prices.active, true),
  eq(prices.currency, 'USD'),
  eq(prices.interval, 'one_time'),
);

export function createCatalogRepository(db: Db) {
  /**
   * Builds the WHERE for the shop listing from validated filters.
   *
   * The track filter is an EXISTS subquery, not a join. A join to
   * product_tracks returns one row per track a product belongs to, so a
   * workbook in two tracks would appear twice in the grid and twice in the
   * count. The usual patch is DISTINCT, but DISTINCT ON then forces ORDER BY
   * to begin with the deduplicating columns — which makes "cheapest first"
   * impossible to express.
   *
   * EXISTS asks only "is there at least one matching row", returns products
   * once each, and leaves the ordering free. It also stops at the first hit
   * instead of gathering every match.
   */
  const shopWhere = (filters: ShopFilters, trackId?: string) =>
    and(
      isVisible(),
      filters.level ? eq(products.level, filters.level) : undefined,
      filters.type ? eq(products.type, filters.type) : undefined,
      trackId
        ? exists(
            db
              .select({ one: sql`1` })
              .from(productTracks)
              .where(
                and(
                  eq(productTracks.productId, products.id),
                  eq(productTracks.trackId, trackId),
                ),
              ),
          )
        : undefined,
      filters.q
        ? /*
           * websearch_to_tsquery is the forgiving parser: it accepts what a
           * person types, quoted phrases and all, and does not throw on
           * stray punctuation the way to_tsquery does. The value is a bound
           * parameter, not interpolated text.
           */
          sql`${products.searchVector} @@ websearch_to_tsquery('english', ${filters.q})`
        : undefined,
    );

  const orderFor = (sort: ShopFilters['sort']) => {
    switch (sort) {
      case 'newest':
        return [desc(products.createdAt)];
      case 'price_asc':
        /*
         * Free products have no price row at all, so the left join leaves
         * NULL. Postgres sorts NULLs last ascending by default, which puts
         * the free workbook after the paid ones — wrong for "cheapest
         * first", so it is stated explicitly.
         */
        return [
          sql`${prices.amountCents} asc nulls first`,
          asc(products.sortOrder),
        ];
      case 'price_desc':
        return [
          sql`${prices.amountCents} desc nulls last`,
          asc(products.sortOrder),
        ];
      default:
        /* 'popular' until there are orders to count: the editors' order. */
        return [asc(products.sortOrder)];
    }
  };

  return {
    /** All tracks, in the order editors chose. */
    async listTracks() {
      return db.select().from(tracks).orderBy(asc(tracks.sortOrder));
    },

    async findTrackBySlug(slug: string) {
      const [row] = await db
        .select()
        .from(tracks)
        .where(eq(tracks.slug, slug))
        .limit(1);
      return row ?? null;
    },

    /**
     * One page of the shop grid, plus the total for the pager.
     *
     * The count is a second query against the same WHERE rather than
     * something clever with a window function, because the two have
     * different shapes: the page needs a LIMIT, the total must ignore it.
     */
    async listProducts(filters: ShopFilters, trackId?: string) {
      const offset = (filters.page - 1) * filters.perPage;

      const rows = await db
        .select({
          id: products.id,
          slug: products.slug,
          title: products.title,
          subtitle: products.subtitle,
          level: products.level,
          type: products.type,
          isFree: products.isFree,
          membersIncluded: products.membersIncluded,
          includesAnswerSheet: products.includesAnswerSheet,
          thumbnailKey: products.thumbnailKey,
          sortOrder: products.sortOrder,
          createdAt: products.createdAt,
          amountCents: prices.amountCents,
          currency: prices.currency,
        })
        .from(products)
        /*
         * Still a LEFT join, not inner: CertReady is free and has no price
         * row, and an inner join would drop it from the shop entirely.
         */
        .leftJoin(
          prices,
          and(eq(prices.productId, products.id), activeUsdPrice),
        )
        .where(shopWhere(filters, trackId))
        /* `products.id` as a tiebreak so equal sort keys paginate stably. */
        .orderBy(...orderFor(filters.sort), asc(products.id))
        .limit(filters.perPage)
        .offset(offset);

      return rows;
    },

    async countProducts(filters: ShopFilters, trackId?: string) {
      const [row] = await db
        .select({ total: count() })
        .from(products)
        .where(shopWhere(filters, trackId));

      return row?.total ?? 0;
    },

    /**
     * The tracks belonging to a batch of products, for the shop grid's chips.
     *
     * Fetched separately for the reason that runs through this whole file:
     * joining product_tracks onto the listing would return a workbook once
     * per track it is in, breaking both the count and the page size. Here
     * the multiplication is harmless, because the caller is going to group
     * the rows by product anyway.
     *
     * One extra query for a whole page — not one per card. Twelve cards
     * each fetching their own tracks is the N+1 problem, and it is the
     * commonest way a page that was fast with test data becomes slow with
     * real data.
     */
    async listTracksForProducts(productIds: string[]) {
      /* An empty IN () is invalid SQL, and there is nothing to ask anyway. */
      if (productIds.length === 0) {
        return [];
      }

      return db
        .select({
          productId: productTracks.productId,
          id: tracks.id,
          slug: tracks.slug,
          name: tracks.name,
          icon: tracks.icon,
          colourToken: tracks.colourToken,
        })
        .from(productTracks)
        .innerJoin(tracks, eq(tracks.id, productTracks.trackId))
        .where(inArray(productTracks.productId, productIds))
        .orderBy(asc(tracks.sortOrder));
    },

    /**
     * Everything a product page needs.
     *
     * Several small queries rather than one wide join. A join across tracks,
     * media and versions multiplies rows — three media and two versions
     * gives six copies of the product — and then the code has to
     * de-duplicate what SQL just duplicated. For a single page, a handful of
     * indexed lookups is both faster to read and faster to run.
     */
    async findProductBySlug(slug: string) {
      const [product] = await db
        .select()
        .from(products)
        .where(and(eq(products.slug, slug), isVisible()))
        .limit(1);

      if (!product) {
        return null;
      }

      const [productTrackRows, media, [currentVersion], [price]] =
        await Promise.all([
          db
            .select({
              id: tracks.id,
              slug: tracks.slug,
              name: tracks.name,
              icon: tracks.icon,
              colourToken: tracks.colourToken,
            })
            .from(productTracks)
            .innerJoin(tracks, eq(tracks.id, productTracks.trackId))
            .where(eq(productTracks.productId, product.id))
            .orderBy(asc(tracks.sortOrder)),

          db
            .select()
            .from(productMedia)
            .where(eq(productMedia.productId, product.id))
            .orderBy(asc(productMedia.sortOrder)),

          db
            .select()
            .from(productVersions)
            .where(
              and(
                eq(productVersions.productId, product.id),
                eq(productVersions.isCurrent, true),
              ),
            )
            .limit(1),

          db
            .select()
            .from(prices)
            .where(and(eq(prices.productId, product.id), activeUsdPrice))
            .limit(1),
        ]);

      return {
        product,
        tracks: productTrackRows,
        media,
        currentVersion: currentVersion ?? null,
        price: price ?? null,
      };
    },

    /** Slugs of every visible product, for the sitemap and static params. */
    async listVisibleSlugs() {
      const rows = await db
        .select({ slug: products.slug, updatedAt: products.updatedAt })
        .from(products)
        .where(isVisible())
        .orderBy(asc(products.sortOrder));
      return rows;
    },

    /** Used by tests and the admin panel; bypasses no visibility rules. */
    async findProductsBySlugs(slugs: readonly string[]) {
      if (slugs.length === 0) {
        return [];
      }
      return db
        .select()
        .from(products)
        .where(inArray(products.slug, [...slugs]));
    },
  };
}

export type CatalogRepository = ReturnType<typeof createCatalogRepository>;
