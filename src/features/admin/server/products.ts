import 'server-only';

/**
 * admin/server/products.ts
 * The catalogue as staff manage it: what is for sale, and which file a
 * buyer actually receives.
 */
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  prices,
  products,
  productTracks,
  productVersions,
  tracks,
} from '@/db/schema';
import { parseStory, type StoryBlock } from '@/features/catalog/story';

export interface ProductListRow {
  id: string;
  slug: string;
  type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
  title: string;
  status: string;
  level: string;
  isFree: boolean;
  membersIncluded: boolean;
  downloadLimit: number | null;
  includesAnswerSheet: boolean;
  thumbnailKey: string | null;
  amountCents: number | null;
  currency: string | null;
  versionCount: number;
  hasCurrentVersion: boolean;
  /** The first track it sits in, for the line under the title. */
  trackName: string | null;
  /**
   * That same track's colour token, which the generated cover needs for
   * both its hue and the word across its foot. Carried next to the name
   * so the two can never describe different tracks.
   */
  trackColourToken: string | null;
}

/** The four figures across the top of the catalogue page. */
export interface CatalogueSummary {
  onSale: number;
  readyToDeliver: number;
  missingFile: number;
  draft: number;
  total: number;
  minCents: number | null;
  maxCents: number | null;
  tracks: { slug: string; name: string }[];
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
  descriptionMd: string | null;
  /** Null when this workbook has never been opened in the block editor. */
  storyBlocks: StoryBlock[] | null;
  level: string;
  /** Whether each page carries the buyer's name and order number. */
  stampDownloads: boolean;
  /** The one track the Details form edits. Null if none is attached. */
  trackId: string | null;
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
          level: products.level,
          isFree: products.isFree,
          membersIncluded: products.membersIncluded,
          downloadLimit: products.downloadLimit,
          includesAnswerSheet: products.includesAnswerSheet,
          thumbnailKey: products.thumbnailKey,
          amountCents: activePrice.amountCents,
          currency: activePrice.currency,
          versionCount: count(productVersions.id),
          /*
           * A correlated subquery, not a join. A product can sit in
           * several tracks, and joining them would multiply the row
           * once per track - the same trap the price join above
           * avoids. LIMIT 1 keeps it to the one shown under the title.
           */
          trackName: sql<string | null>`(
            select t.name from product_tracks pt
            join tracks t on t.id = pt.track_id
            where pt.product_id = ${products.id}
            order by t.sort_order, t.name
            limit 1
          )`,
          /* Same subquery, same ordering, so the colour and the name
             always come from the one track. */
          trackColourToken: sql<string | null>`(
            select t.colour_token from product_tracks pt
            join tracks t on t.id = pt.track_id
            where pt.product_id = ${products.id}
            order by t.sort_order, t.name
            limit 1
          )`,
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
        /*
         * Withdrawn workbooks are not in the shop and are not in this
         * list. summary() below has always excluded them, so without
         * this the header and the table disagreed by exactly the
         * number of withdrawn rows: the figures said one thing and the
         * rows underneath said another, which is the contradiction
         * this module's test exists to prevent. Every other query that
         * touches products - the dashboard, admin search, the
         * storefront, pricing - already filters this way.
         */
        .where(isNull(products.deletedAt))
        .groupBy(
          products.id,
          products.slug,
          products.type,
          products.title,
          products.status,
          products.level,
          products.isFree,
          products.membersIncluded,
          products.downloadLimit,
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

    /**
     * The four figures across the top of the catalogue page.
     *
     * Counted in SQL in one round trip rather than by reading the list
     * and counting in JavaScript. Those two can disagree the moment the
     * list is paged - and a header reading "16 missing a file" above a
     * page showing six of them is exactly the sort of quiet lie that
     * makes people stop trusting the whole screen.
     */
    async summary(): Promise<CatalogueSummary> {
      /*
       * Written out in full rather than built from the query builder,
       * and the reason is worth knowing.
       *
       * Embedding a column in a Drizzle `sql` template renders it
       * UNQUALIFIED - plain "id" - whenever the surrounding query has
       * no joins. Inside a correlated subquery that is a silent
       * disaster: `where v.product_id = "id"` resolves "id" against the
       * subquery's own table first, so it compares product_versions.id
       * with itself, matches nothing, raises no error, and reports that
       * the shop has nothing ready to deliver. The header said 0 while
       * the rows below it said 1.
       *
       * Spelled out here, every identifier qualified, so the SQL means
       * what it reads as.
       */
      const counted = await db.execute(sql`
        select
          count(*)::int as total,
          count(*) filter (where p.status = 'published')::int as on_sale,
          count(*) filter (where p.status = 'draft')::int as draft,
          count(*) filter (
            where p.status = 'published'
              and exists (
                select 1 from product_versions v
                where v.product_id = p.id and v.is_current
              )
          )::int as ready_to_deliver,
          count(*) filter (
            where p.status = 'published'
              and not exists (
                select 1 from product_versions v
                where v.product_id = p.id and v.is_current
              )
          )::int as missing_file
        from products p
        where p.deleted_at is null
      `);

      const counts = (counted as unknown as Record<string, number>[])[0];

      const ranged = await db.execute(sql`
        select min(pr.amount_cents)::int as min_cents,
               max(pr.amount_cents)::int as max_cents
        from prices pr
        join products p on p.id = pr.product_id
        where pr.active
          and p.status = 'published'
          and p.deleted_at is null
      `);

      const range = (ranged as unknown as Record<string, number | null>[])[0];

      const trackRows = await db
        .select({ slug: tracks.slug, name: tracks.name })
        .from(tracks)
        .orderBy(tracks.sortOrder, tracks.name);

      return {
        total: counts?.total ?? 0,
        onSale: counts?.on_sale ?? 0,
        draft: counts?.draft ?? 0,
        readyToDeliver: counts?.ready_to_deliver ?? 0,
        missingFile: counts?.missing_file ?? 0,
        minCents: range?.min_cents ?? null,
        maxCents: range?.max_cents ?? null,
        tracks: trackRows,
      };
    },

    /**
     * The three fields the catalogue's side panel edits.
     *
     * Deliberately NOT updateDetails. That one rewrites the title, slug
     * and type as well, so calling it from a panel that shows none of
     * them would quietly overwrite whatever another tab had just saved
     * with whatever this tab happened to be holding.
     */
    async updateCommerce(
      productId: string,
      values: {
        amountCents: number | null;
        downloadLimit: number | null;
        membersIncluded: boolean;
        /*
         * Optional, and absent means "leave it alone" rather than
         * "false". The catalogue's side panel posts to the same action
         * without a stamping checkbox, and an unchecked box and a field
         * that was never on the form look identical in a FormData - so
         * reading it as a plain boolean would quietly turn stamping off
         * for every workbook edited from the list.
         */
        stampDownloads?: boolean | undefined;
      },
    ): Promise<void> {
      await db.transaction(async (tx) => {
        await tx
          .update(products)
          .set({
            downloadLimit: values.downloadLimit,
            membersIncluded: values.membersIncluded,
            ...(values.stampDownloads === undefined
              ? {}
              : { stampDownloads: values.stampDownloads }),
          })
          .where(eq(products.id, productId));

        /*
         * Prices are append-only: the old row is deactivated, never
         * edited. A receipt from last month has to keep meaning what it
         * said, and an UPDATE would rewrite history under it.
         */
        await tx
          .update(prices)
          .set({ active: false })
          .where(eq(prices.productId, productId));

        if (values.amountCents !== null) {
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

    async detail(slug: string): Promise<ProductDetail | null> {
      const [product] = await db
        .select({
          id: products.id,
          slug: products.slug,
          type: products.type,
          title: products.title,
          subtitle: products.subtitle,
          descriptionMd: products.descriptionMd,
          storyBlocks: products.storyBlocks,
          level: products.level,
          status: products.status,
          isFree: products.isFree,
          membersIncluded: products.membersIncluded,
          downloadLimit: products.downloadLimit,
          includesAnswerSheet: products.includesAnswerSheet,
          thumbnailKey: products.thumbnailKey,
          stampDownloads: products.stampDownloads,
          /* Same subquery and ordering as trackName below, so the id
             and the name always describe the one track. */
          trackId: sql<string | null>`(
            select t.id from product_tracks pt
            join tracks t on t.id = pt.track_id
            where pt.product_id = ${products.id}
            order by t.sort_order, t.name
            limit 1
          )`,
          trackName: sql<string | null>`(
            select t.name from product_tracks pt
            join tracks t on t.id = pt.track_id
            where pt.product_id = ${products.id}
            order by t.sort_order, t.name
            limit 1
          )`,
          /* Same subquery, same ordering, so the colour and the name
             always come from the one track. */
          trackColourToken: sql<string | null>`(
            select t.colour_token from product_tracks pt
            join tracks t on t.id = pt.track_id
            where pt.product_id = ${products.id}
            order by t.sort_order, t.name
            limit 1
          )`,
          amountCents: activePrice.amountCents,
          currency: activePrice.currency,
        })
        .from(products)
        .leftJoin(activePrice, eq(activePrice.productId, products.id))
        /* Same reason as list(): a withdrawn workbook is gone, and
           opening its editor as though it were live invites an edit
           that silently goes nowhere. */
        .where(
          and(
            eq(products.slug, slug.trim().toLowerCase()),
            isNull(products.deletedAt),
          ),
        )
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
        /*
         * Parsed here rather than trusted. jsonb gives back whatever was
         * put in, and this column is old enough to outlive a block shape;
         * parseStory turns anything it does not recognise into null,
         * which the page reads as "no story yet" and falls back to the
         * Markdown - a stale page beats a crashed one.
         */
        storyBlocks: parseStory(product.storyBlocks),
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
        /*
         * Optional, and left alone when absent. The Details form no
         * longer offers it - a workbook's format is chosen once, when
         * it is created - but create() still sets it through this same
         * shape, so the field stays.
         */
        type?: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
        /**
         * The single track the Details form shows. Undefined leaves
         * whatever is attached; a value replaces it; null detaches.
         *
         * Only the track this form displayed is replaced, not every
         * row: the join table allows several, the storefront reads them
         * all, and clearing the lot would silently drop one nobody on
         * this screen could see.
         */
        trackId?: string | null;
        subtitle: string | null;
        level:
          | 'beginner'
          | 'beginner_intermediate'
          | 'intermediate'
          | 'all_levels';
        /*
         * These three are the Pricing & access card's business now, and
         * the Details form no longer sends them. Undefined means leave
         * them, which is what stops a title edit deactivating a price:
         * an absent `amount` used to read as "free", and this method
         * answers that by deactivating every row.
         */
        isFree?: boolean;
        includesAnswerSheet?: boolean;
        amountCents?: number | null;
      },
    ): Promise<void> {
      await db.transaction(async (tx) => {
        await tx
          .update(products)
          .set({
            title: values.title,
            slug: values.slug,
            ...(values.type === undefined ? {} : { type: values.type }),
            subtitle: values.subtitle,
            level: values.level,
            ...(values.isFree === undefined ? {} : { isFree: values.isFree }),
            ...(values.includesAnswerSheet === undefined
              ? {}
              : { includesAnswerSheet: values.includesAnswerSheet }),
          })
          .where(eq(products.id, productId));
        /* No price fields sent at all: leave prices untouched. */
        if (values.amountCents === undefined && values.isFree === undefined) {
          /* nothing to do */
        } else if (values.isFree || values.amountCents == null) {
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

        if (values.trackId !== undefined) {
          /* The row the form was showing: first by the same ordering. */
          const [shown] = await tx
            .select({ trackId: productTracks.trackId })
            .from(productTracks)
            .innerJoin(tracks, eq(tracks.id, productTracks.trackId))
            .where(eq(productTracks.productId, productId))
            .orderBy(tracks.sortOrder, tracks.name)
            .limit(1);

          if ((shown?.trackId ?? null) !== values.trackId) {
            if (shown)
              await tx
                .delete(productTracks)
                .where(
                  and(
                    eq(productTracks.productId, productId),
                    eq(productTracks.trackId, shown.trackId),
                  ),
                );

            /* Null detaches and stops there. onConflictDoNothing
               because the chosen track may already be attached as a
               second one. */
            if (values.trackId !== null)
              await tx
                .insert(productTracks)
                .values({ productId, trackId: values.trackId })
                .onConflictDoNothing();
          }
        }
      });
    },

    /**
     * Save a workbook's story: the blocks, the old Markdown, or both.
     *
     * Either field left undefined is left alone in the database rather
     * than written as null. The two forms that call this each carry one
     * of them, and a caller that means to save blocks must not wipe the
     * Markdown nineteen published workbooks are still rendering from.
     * Same absence-is-not-a-value rule as the stamping flag, for the
     * same reason: in a form, "not sent" and "empty" look identical, so
     * the decision has to be made before the data gets here.
     */
    async updateStory(
      productId: string,
      values: {
        descriptionMd?: string | null;
        storyBlocks?: StoryBlock[] | null;
      },
    ): Promise<void> {
      const set = {
        ...(values.descriptionMd === undefined
          ? {}
          : { descriptionMd: values.descriptionMd }),
        ...(values.storyBlocks === undefined
          ? {}
          : { storyBlocks: values.storyBlocks }),
      };
      /* Nothing to do, and an empty .set() is a SQL syntax error. */
      if (Object.keys(set).length === 0) return;
      await db.update(products).set(set).where(eq(products.id, productId));
    },

    /**
     * Other workbooks whose story is worth copying, for the editor's
     * "start from another workbook" box.
     *
     * Only ones that actually have blocks, so the list is empty on the
     * day this ships and fills as stories get written - a dropdown of
     * nineteen workbooks that would each paste an empty story is worse
     * than no dropdown. Capped at twenty: it is a convenience, not a
     * browser.
     */
    async storySources(
      excludeProductId: string,
    ): Promise<{ slug: string; title: string; blocks: StoryBlock[] }[]> {
      const rows = await db
        .select({
          slug: products.slug,
          title: products.title,
          storyBlocks: products.storyBlocks,
        })
        .from(products)
        .where(
          and(
            isNull(products.deletedAt),
            sql`${products.storyBlocks} is not null`,
            sql`${products.id} <> ${excludeProductId}`,
          ),
        )
        .orderBy(products.title)
        .limit(20);

      return rows.flatMap((row) => {
        const blocks = parseStory(row.storyBlocks);
        /* A story that no longer parses is not offered as a starting
           point - copying it would spread the broken shape. */
        return blocks && blocks.length > 0
          ? [{ slug: row.slug, title: row.title, blocks }]
          : [];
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

    /**
     * Create a workbook from the New workbook screen.
     *
     * Separate from `create` above rather than another pile of optional
     * arguments on it. That one backs the small editor on the product
     * page and writes the eight fields that screen shows; this one backs
     * a screen with five sections and writes what those sections hold,
     * including the track, the description and the delivery rules.
     *
     * One transaction, because a workbook with no price row or no track
     * is not a half-saved workbook, it is a broken one: it would sit in
     * the catalogue looking finished while the shop had nothing to show
     * for it.
     */
    async createWorkbook(values: {
      title: string;
      slug: string;
      type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
      subtitle: string | null;
      descriptionMd: string | null;
      level:
        | 'beginner'
        | 'beginner_intermediate'
        | 'intermediate'
        | 'all_levels';
      trackId: string | null;
      isFree: boolean;
      membersIncluded: boolean;
      includesAnswerSheet: boolean;
      amountCents: number | null;
      compareAtCents: number | null;
      downloadLimit: number | null;
      stampDownloads: boolean;
    }): Promise<{ id: string; slug: string }> {
      return db.transaction(async (tx) => {
        const [product] = await tx
          .insert(products)
          .values({
            title: values.title,
            slug: values.slug,
            type: values.type,
            subtitle: values.subtitle,
            descriptionMd: values.descriptionMd,
            level: values.level,
            isFree: values.isFree,
            membersIncluded: values.membersIncluded,
            includesAnswerSheet: values.includesAnswerSheet,
            downloadLimit: values.downloadLimit,
            stampDownloads: values.stampDownloads,
            /*
             * Always a draft. The screen has a Publish button, but it
             * runs the publish path afterwards so that publishing goes
             * through the same checks and the same audit entry as
             * publishing anything else. Creating straight into
             * 'published' would be a second way to publish that nobody
             * would remember to keep in step.
             */
            status: 'draft',
          })
          .returning({ id: products.id, slug: products.slug });
        if (!product) throw new Error('Product was not created');

        if (!values.isFree && values.amountCents !== null) {
          await tx.insert(prices).values({
            productId: product.id,
            amountCents: values.amountCents,
            compareAtCents: values.compareAtCents,
            currency: 'USD',
            interval: 'one_time',
            active: true,
          });
        }

        if (values.trackId) {
          await tx
            .insert(productTracks)
            .values({ productId: product.id, trackId: values.trackId });
        }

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
