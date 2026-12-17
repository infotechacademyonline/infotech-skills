/**
 * product-assets.ts
 * The files behind a product: downloadable versions, and public imagery.
 * Called by: src/db/schema/index.ts, the download route, product pages.
 *
 * Blueprint section 10. These are two different kinds of file and they are
 * deliberately not one table: a cover image is public and served from a CDN,
 * a workbook PDF is private and may only be reached through an access check.
 * Mixing them invites serving the wrong one.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps, tsvector } from './_columns';
import { products } from './catalog';

/**
 * One release of a product's file. Versions exist because workbooks get
 * revised, and the blueprint promises buyers an "Update available" badge.
 *
 * Keeping old rows means a buyer who downloaded 1.0 can be told what changed
 * in 1.2, and a download logged last year still points at the exact bytes
 * that were sent. A single `file_key` column on products would have thrown
 * all of that away on the first revision.
 */
export const productVersions = pgTable(
  'product_versions',
  {
    id: primaryId(),
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'cascade',
    }),
    /** Editor-facing label such as '1.2'. Free text: not every product counts the same way. */
    versionLabel: text('version_label').notNull(),

    /**
     * Where the file sits in the private bucket, e.g.
     * 'workbooks/cloud-security/1.2.pdf'.
     *
     * A key, not a URL. URLs for this file are generated on demand, signed,
     * and expire in five minutes (blueprint section 12). Storing a URL would
     * mean storing something either permanently public or already expired.
     */
    storageKey: text('storage_key').notNull(),

    /*
     * bigint, not integer. A 4-byte integer stops at about 2.1 billion,
     * which is 2.1GB — plausible for a video course later. The cost is that
     * JavaScript cannot hold every 64-bit integer exactly, so Drizzle hands
     * these back as strings unless told otherwise; `mode: 'number'` is safe
     * here because no real file approaches 2^53 bytes.
     */
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    pageCount: integer('page_count'),

    /**
     * SHA-256 of the file. Lets us prove the bytes we serve are the bytes we
     * published — useful when a buyer reports a corrupt download, and the
     * difference between "we checked" and "we assume".
     */
    checksumSha256: text('checksum_sha256'),
    /** Companion answer sheet, kept with the same release as the workbook. */
    answerSheetStorageKey: text('answer_sheet_storage_key'),
    answerSheetFilename: text('answer_sheet_filename'),
    answerSheetFileSizeBytes: bigint('answer_sheet_file_size_bytes', {
      mode: 'number',
    }),
    answerSheetPageCount: integer('answer_sheet_page_count'),
    answerSheetChecksumSha256: text('answer_sheet_checksum_sha256'),
    changelog: text('changelog'),
    isCurrent: boolean('is_current').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('product_versions_product_id_idx').on(t.productId),

    /*
     * At most one current version per product, enforced by the database.
     *
     * A partial unique index is the trick: it only includes rows where
     * is_current is true, so many false rows coexist while a second true row
     * is rejected. Application code that tries to promote a version without
     * demoting the old one now fails loudly instead of leaving two "current"
     * versions and a download route that picks whichever it saw first.
     */
    uniqueIndex('product_versions_one_current_idx')
      .on(t.productId)
      .where(sql`${t.isCurrent}`),

    check(
      'product_versions_size_positive',
      sql`${t.fileSizeBytes} is null or ${t.fileSizeBytes} > 0`,
    ),
    check(
      'product_versions_pages_positive',
      sql`${t.pageCount} is null or ${t.pageCount} > 0`,
    ),
  ],
);

/** Private documents that can be rendered from a product version. */
export const versionDocumentRole = pgEnum('version_document_role', [
  'workbook',
  'answer_sheet',
]);
export type VersionDocumentRole =
  (typeof versionDocumentRole.enumValues)[number];

export const mediaKind = pgEnum('media_kind', [
  'cover',
  'mockup',
  'preview_page',
  'video_trailer',
]);

/**
 * Public imagery for a product page: the cover, the 3D mockup, the three to
 * five preview pages the blueprint asks for.
 *
 * Safe to be public, which is exactly why it is separate from
 * product_versions. Nothing in this table needs an access check, and nothing
 * in that one can go without.
 */
export const productMedia = pgTable(
  'product_media',
  {
    id: primaryId(),
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'cascade',
    }),
    kind: mediaKind('kind').notNull(),
    url: text('url').notNull(),
    /** Required for accessibility; empty string is a deliberate "decorative". */
    altText: text('alt_text').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    /* Product pages always ask for one product's media in display order. */
    index('product_media_product_id_sort_idx').on(t.productId, t.sortOrder),
  ],
);

/**
 * One page of one version: the words on it, and how big it is.
 *
 * The pictures of the page live in the bucket, not here. What a database
 * is for is the part you need to QUERY - "which page says 'chain of
 * custody'", "how tall is page 12 so the reader can size the box before
 * the image arrives" - and neither question can be answered by a bucket
 * without downloading things.
 *
 * Keyed by version rather than by product, because a page is a page OF a
 * revision. Page 12 of 1.0 and page 12 of 1.1 are different pages, and a
 * reader part-way through the old one must keep seeing the old one.
 *
 * Blueprint section 12: this is what makes search-inside-the-workbook and
 * the accessible text view possible. Page images cannot be read by a
 * screen reader at all, so without this column the reader would be
 * unusable for anyone who needs one.
 */
export const productVersionPages = pgTable(
  'product_version_pages',
  {
    id: primaryId(),
    versionId: fkId('version_id').references(() => productVersions.id, {
      /*
       * Cascade, unlike most of this schema. These rows are derived: they
       * can be rebuilt from the master PDF at any time, so keeping them
       * after their version has gone protects nothing and leaves rows
       * nobody can interpret.
       */
      onDelete: 'cascade',
    }),
    /** Workbook pages keep the legacy null value; answer sheets use their role. */
    documentRole: versionDocumentRole('document_role')
      .notNull()
      .default('workbook'),
    /** 1-based, as a reader counts and as the reader's URL will say. */
    pageNumber: integer('page_number').notNull(),
    /**
     * The page as DISPLAYED, in PDF points, with /Rotate already applied.
     * Real rather than integer because PDF points are fractional: A4 is
     * 595.276 wide, and rounding it would slowly misplace a reader's
     * zoom box.
     */
    widthPt: real('width_pt').notNull(),
    heightPt: real('height_pt').notNull(),
    /** Extracted at publish time. Empty for a page that is all picture. */
    text: text('text').notNull().default(''),
    /* Maintained by Postgres, for the same reason products.search_vector is. */
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`to_tsvector('english', coalesce(text, ''))`,
    ),
    ...timestamps,
  },
  (t) => [
    /*
     * One row per page per version. Without this, a re-run of the page
     * builder silently doubles every page and the reader starts showing
     * page 7 twice.
     */
    uniqueIndex('product_version_pages_version_role_page_key').on(
      t.versionId,
      t.documentRole,
      t.pageNumber,
    ),

    /* "Find this phrase in this workbook" is the whole point of the text. */
    index('product_version_pages_search_idx').using('gin', t.searchVector),

    /* Pages are counted from 1; 0 or -3 is a bug, not a page. */
    check(
      'product_version_pages_page_number_positive',
      sql`${t.pageNumber} > 0`,
    ),
  ],
);
