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
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { products } from './catalogue';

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
