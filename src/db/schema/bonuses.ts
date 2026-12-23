/**
 * bonuses.ts
 * The free ebooks a workbook is given away with.
 * Called by: src/db/schema/index.ts, the admin bonuses tab, the library.
 *
 * Two tables rather than one, because the design asks for a bonus to be
 * reusable: "pick from your bonus library - edit it once, it updates
 * everywhere". An ebook is a thing that exists on its own; attaching it
 * to a workbook is a separate fact. Storing the ebook's title and file on
 * the attachment would make four copies of one cheat sheet, and editing
 * it would mean editing four rows and hoping.
 *
 * A bonus is one of two things, and the attachment says which:
 *
 *  - an ebook from the library, uploaded for this purpose; or
 *  - another workbook from the store, given away free, which brings its
 *    own cover, its own files and its own price.
 *
 * The second is why worth is not on the attachment. A store workbook's
 * worth is its price, which already lives in `prices` and changes there -
 * copying it here would let the shop advertise a "worth" the store
 * itself contradicts, which is exactly what the design's own guidance
 * card warns against.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { products } from './catalog';
import { fileAudience } from './product-assets';

/**
 * An ebook that can be given away, independent of any one workbook.
 *
 * This is the "bonus library". A row here is not yet a bonus - it
 * becomes one when a workbook points at it.
 */
export const bonusEbooks = pgTable(
  'bonus_ebooks',
  {
    id: primaryId(),

    title: text('title').notNull(),

    /**
     * "One line - what it helps with", capped at 90 in the editor.
     *
     * Empty rather than null: there is no difference worth modelling
     * between "no line yet" and "a blank line", and a nullable text
     * column makes every reader handle both.
     */
    oneLiner: text('one_liner').notNull().default(''),

    /**
     * What the ebook really sells for on its own, in cents.
     *
     * Nullable, and the nullability is the feature. The design draws a
     * bonus with no worth price in red, warns that the total will not
     * show on the store until it has one, and still lets staff save it -
     * so "not priced yet" has to be storable. Zero would be a claim that
     * it is worth nothing.
     */
    worthCents: integer('worth_cents'),

    /**
     * An uploaded cover. Null means the generated book cover is drawn
     * from the title, which is what the rest of the shop does.
     */
    coverStorageKey: text('cover_storage_key'),

    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    pageCount: integer('page_count'),
    checksumSha256: text('checksum_sha256'),

    ...timestamps,
  },
  (t) => [
    check(
      'bonus_ebooks_worth_not_negative',
      sql`${t.worthCents} is null or ${t.worthCents} >= 0`,
    ),
    check(
      'bonus_ebooks_size_positive',
      sql`${t.fileSizeBytes} is null or ${t.fileSizeBytes} > 0`,
    ),
    check(
      'bonus_ebooks_pages_positive',
      sql`${t.pageCount} is null or ${t.pageCount} > 0`,
    ),
  ],
);

/**
 * One bonus on one workbook, in the order buyers see it.
 *
 * Exactly one of `bonusEbookId` and `bonusProductId` is set. The check
 * constraint says so in the database rather than only in the action that
 * writes it, because a row with both is not a bonus anybody can render,
 * and a row with neither is not a bonus at all.
 */
export const productBonuses = pgTable(
  'product_bonuses',
  {
    id: primaryId(),

    /** The workbook being bought. */
    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'cascade',
    }),

    /**
     * An ebook from the library.
     *
     * Restricted on delete, which is the default: an ebook that is
     * somebody's bonus should not be deletable out from under them. The
     * tab removes the attachment first.
     */
    bonusEbookId: uuid('bonus_ebook_id').references(() => bonusEbooks.id),

    /**
     * Another workbook, given free. Also restricted: archiving a
     * workbook that is another one's bonus should fail loudly rather
     * than quietly empty a bonus list buyers have already been shown.
     */
    bonusProductId: uuid('bonus_product_id').references(() => products.id),

    /** The order buyers see. Staff drag these around. */
    sortOrder: integer('sort_order').notNull().default(0),

    ...timestamps,
  },
  (t) => [
    index('product_bonuses_product_idx').on(t.productId),

    /*
     * One bonus of each kind per workbook. Adding the same cheat sheet
     * twice is a mis-click, and the second one would be drawn as another
     * line in "what buyers see" with its worth counted twice.
     */
    uniqueIndex('product_bonuses_ebook_key')
      .on(t.productId, t.bonusEbookId)
      .where(sql`${t.bonusEbookId} is not null`),
    uniqueIndex('product_bonuses_product_key')
      .on(t.productId, t.bonusProductId)
      .where(sql`${t.bonusProductId} is not null`),

    check(
      'product_bonuses_exactly_one_source',
      sql`(${t.bonusEbookId} is not null)::int + (${t.bonusProductId} is not null)::int = 1`,
    ),

    /* A workbook cannot be its own free bonus. */
    check(
      'product_bonuses_not_itself',
      sql`${t.bonusProductId} is null or ${t.bonusProductId} <> ${t.productId}`,
    ),
  ],
);

/**
 * The per-workbook switches the design puts above the list.
 *
 * A table of its own rather than five more columns on `products`.
 * `products` is already the widest table here and is selected whole in
 * several places, so five columns that one tab reads would be carried by
 * every one of those reads. A row exists only once a workbook's bonuses
 * have been touched, and its absence is the default - which is why every
 * column below also has one.
 */
export const productBonusSettings = pgTable('product_bonus_settings', {
  productId: fkId('product_id')
    .primaryKey()
    .references(() => products.id, { onDelete: 'cascade' }),

  /**
   * The master switch. Off means nothing about bonuses shows on the
   * store, whatever is in the list - so staff can prepare an offer and
   * turn it on later, or pull one without dismantling the setup.
   */
  enabled: boolean('enabled').notNull().default(false),

  /**
   * Who gets them. Defaults to buyers only, as the design shows:
   * members already read online, so keeping bonuses for buyers is what
   * gives somebody a reason to buy rather than subscribe.
   */
  audience: fileAudience('audience').notNull().default('buyers_only'),

  /** Whether the product page shows each worth and the total. */
  showWorth: boolean('show_worth').notNull().default(true),

  /**
   * When the offer ends, or null for open-ended.
   *
   * A real date that the store displays as itself. The design is
   * explicit that there is never a fake countdown, so there is nothing
   * here to generate one from.
   */
  endsAt: timestamp('ends_at', { withTimezone: true }),

  /** Whether refunding an order takes its bonuses back too. */
  revokeOnRefund: boolean('revoke_on_refund').notNull().default(true),

  ...timestamps,
});
