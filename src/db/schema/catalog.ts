/**
 * catalog.ts
 * What we sell and how shoppers browse it: tracks, products, and the
 * many-to-many link between them.
 * Called by: src/db/schema/index.ts, and the catalog repository layer.
 *
 * Blueprint sections 4 and 10. The shape here answers the questions the shop
 * actually asks — "which published workbooks are in Cybersecurity, at
 * beginner level, cheapest first" — rather than mirroring the screens.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
/*
 * Type-only, and erased at build time, so this does not make the schema
 * depend on a feature at runtime. The alternative was a second copy of
 * the block type living next to the column, which is the copy that goes
 * stale the first time a block grows a field.
 */
import type { StoryBlock } from '@/features/catalog/story';
import { fkId, primaryId, softDelete, timestamps, tsvector } from './_columns';

/*
 * Enums are a constraint, not a label. Postgres rejects any value outside the
 * list, so a typo like 'publshed' fails at the INSERT instead of silently
 * creating a product that no query will ever match.
 *
 * The trade-off: adding a value later needs a migration (ALTER TYPE ... ADD
 * VALUE). That is the right trade for a fixed vocabulary like this one, and
 * the wrong trade for anything users invent — tags would be a table.
 */

/** Blueprint section 10: pdf today, the rest already named so adding a video course later is not a rewrite. */
export const productType = pgEnum('product_type', [
  'pdf',
  'bundle',
  'video_course',
  'file_pack',
]);

export const productStatus = pgEnum('product_status', [
  'draft',
  'published',
  'archived',
]);

/**
 * The levels your catalogue actually uses. Two of the 19 workbooks are
 * "Beginner–Intermediate" and three are "All levels", so those are real
 * values, not edge cases to round off.
 */
export const productLevel = pgEnum('product_level', [
  'beginner',
  'beginner_intermediate',
  'intermediate',
  'all_levels',
]);

/** The six tracks from blueprint section 4. A topic shoppers filter by. */
export const tracks = pgTable(
  'tracks',
  {
    id: primaryId(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    /** Lucide icon name, e.g. 'shield'. Chosen by editors, so not an enum. */
    icon: text('icon').notNull(),
    /** A design-token name such as 'accent-cyber', never a raw hex value. */
    colourToken: text('colour_token').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex('tracks_slug_key').on(t.slug)],
);

/**
 * A product is anything sellable: a workbook, and later a bundle or a course.
 *
 * Note what is NOT here. No price column — a product has many prices over
 * time and per currency, so prices are their own table. No file path — a
 * product has many versions, so those are their own table too. Putting
 * either here would mean losing history the first time something changed.
 */
export const products = pgTable(
  'products',
  {
    id: primaryId(),
    /** The URL segment, e.g. 'cloud-security'. Stable: changing it breaks links. */
    slug: text('slug').notNull(),
    type: productType('type').notNull().default('pdf'),
    title: text('title').notNull(),
    /** The one-line promise: "Find the root cause of a breach in 5 guided labs". */
    subtitle: text('subtitle'),
    /** Markdown, rendered on the server. Stored as written so editors can re-edit it. */
    descriptionMd: text('description_md'),
    /**
     * The product story as ordered blocks. See features/catalog/story.ts.
     *
     * Null means this workbook has not been moved onto the block editor
     * yet, and the page falls back to `descriptionMd` above. Both columns
     * are kept: the fallback is what lets nineteen already-published
     * workbooks keep their pages while the new ones are written, and
     * throwing the Markdown away the day the editor shipped would have
     * made that a migration with no way back.
     *
     * jsonb rather than json - it is compared and indexed as a value, and
     * Postgres keeps it parsed instead of re-reading the text each time.
     */
    storyBlocks: jsonb('story_blocks').$type<StoryBlock[]>(),
    level: productLevel('level').notNull(),
    status: productStatus('status').notNull().default('draft'),
    /** CertReady is free in exchange for an email (blueprint section 4). */
    isFree: boolean('is_free').notNull().default(false),
    /** Whether a membership grants read_online access to this product. */
    membersIncluded: boolean('members_included').notNull().default(true),
    /** Whether each published release must include a companion answer sheet. */
    includesAnswerSheet: boolean('includes_answer_sheet')
      .notNull()
      .default(false),
    /** Private storage key for the product's public thumbnail, when uploaded. */
    thumbnailKey: text('thumbnail_key'),
    sortOrder: integer('sort_order').notNull().default(0),

    /**
     * How many times one buyer may download this product. NULL means "use
     * the default", which lives in the downloads service rather than here.
     *
     * Nullable rather than `.notNull().default(5)` because those two states
     * are different things. NULL says nobody has made a decision about this
     * product, so it follows the house rule and moves when the house rule
     * moves. A stored 5 says somebody chose 5, and it should stay 5 even if
     * the default later becomes 3. A default would erase that distinction
     * the moment the column was added, by writing a decision nobody made
     * onto all nineteen existing products.
     */
    downloadLimit: integer('download_limit'),

    /**
     * Whether a downloaded copy carries the buyer's name on every page.
     *
     * Stamping has been unconditional until now, which is the right default
     * and stays the default here. The admin design puts it on screen as a
     * switch because there are files it makes no sense for - a template
     * somebody is meant to fill in and hand on, say - and the alternative
     * to a switch is staff not shipping that file at all.
     *
     * `true` for every existing row, which is what was already happening.
     */
    stampDownloads: boolean('stamp_downloads').notNull().default(true),

    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),

    /**
     * Full-text search, maintained by Postgres rather than by us.
     *
     * A generated column is recomputed on every INSERT and UPDATE, so it can
     * never disagree with the columns it is built from — unlike a column the
     * application remembers to refresh. `to_tsvector` stems and strips: it
     * turns "Investigating Networks" into 'investig':1 'network':2, which is
     * why a search for "network investigation" finds it.
     *
     * The English dictionary is named explicitly. Relying on the server's
     * default would make the stored value depend on server configuration,
     * and Postgres refuses to generate a column from an expression that can
     * change like that.
     */
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(title, '') || ' ' || coalesce(subtitle, '') || ' ' || coalesce(description_md, ''))`,
    ),

    ...timestamps,
    ...softDelete,
  },
  (t) => [
    /* A slug must be unique or two products fight over one URL. */
    uniqueIndex('products_slug_key').on(t.slug),

    /*
     * The shop's main query is "published products, in display order". This
     * index holds exactly those rows, already sorted, so Postgres reads the
     * answer instead of scanning the table and sorting it.
     *
     * It is partial (`where`) on purpose: drafts and archived products are
     * never in that listing, so keeping them out makes the index smaller and
     * faster, and means editing a draft does not touch it at all.
     */
    index('products_shop_listing_idx')
      .on(t.status, t.sortOrder)
      .where(sql`${t.deletedAt} is null and ${t.status} = 'published'`),

    /* GIN is the index type for "which rows contain this word". */
    index('products_search_idx').using('gin', t.searchVector),

    /*
     * A limit of zero would mean "bought it, may never open it", and a
     * negative one is meaningless. Neither is a policy anyone would choose
     * on purpose, so the database refuses to hold one. The UI will refuse
     * too, one day; this is the floor that holds when the UI is a psql
     * prompt.
     */
    check(
      'products_download_limit_positive',
      sql`${t.downloadLimit} is null or ${t.downloadLimit} > 0`,
    ),
  ],
);

/**
 * Which products sit in which tracks.
 *
 * A join table because the relationship is many-to-many: a product can
 * belong to more than one track, and a track holds many products. The
 * alternative — a `track_id` column on products — would force each workbook
 * into exactly one track, and "Python Automation Builder" is plausibly both
 * Programming & AI and Career.
 *
 * The primary key is the pair of columns, which is what makes the same
 * product impossible to add to the same track twice.
 */
export const productTracks = pgTable(
  'product_tracks',
  {
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'cascade',
    }),
    trackId: fkId('track_id').references(() => tracks.id, {
      onDelete: 'restrict',
    }),
    ...timestamps,
  },
  (t) => [
    primaryKey({
      name: 'product_tracks_pkey',
      columns: [t.productId, t.trackId],
    }),
    /*
     * The primary key already indexes (product_id, track_id), which answers
     * "which tracks is this product in". It cannot answer "which products
     * are in this track" — an index is only usable from its leading column,
     * like a phone book cannot be searched by first name. Hence this one.
     */
    index('product_tracks_track_id_idx').on(t.trackId),
  ],
);
