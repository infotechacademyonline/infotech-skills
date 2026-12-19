/**
 * settings.ts
 * How the store runs: the handful of choices that apply to the whole
 * shop rather than to one workbook.
 *
 * One row, not a key-value table
 * ------------------------------
 * The tempting shape here is `settings(key text, value text)`, because
 * it never needs a migration. The price is that every read comes back
 * as text and has to be parsed and defaulted at the call site, a typo
 * in a key is a silent null rather than a compile error, and nothing
 * stops two rows claiming the same key. These settings are a known,
 * small, slow-changing list, so they get real columns with real types
 * and real defaults, and adding one costs the migration it should.
 *
 * The single row is enforced in the database, not by convention - see
 * the unique index on the constant below. A second row would make
 * "the store's name" a question with two answers, and whichever the
 * query happened to return first would win.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, timestamps } from './_columns';

export const storeSettings = pgTable(
  'store_settings',
  {
    id: primaryId(),

    /*
     * Always 1. The unique index below then allows exactly one row, and
     * the check keeps anything else out. Together they mean a reader can
     * take the first row without ordering by anything.
     */
    singleton: integer('singleton').notNull().default(1),

    /** Shown on receipts and in the emails buyers receive. */
    storeName: text('store_name').notNull().default('Infotech Skills'),

    /**
     * Where a buyer's reply goes. Null until somebody sets it, which the
     * screen shows as an empty box rather than inventing an address that
     * nobody reads.
     */
    supportEmail: text('support_email'),

    /*
     * Defaults for a NEW workbook, not a rule over existing ones. Each
     * workbook keeps its own copy from the moment it is created, so
     * changing these never silently rewrites what buyers already bought.
     */
    defaultDownloadLimit: integer('default_download_limit')
      .notNull()
      .default(5),
    defaultStampDownloads: boolean('default_stamp_downloads')
      .notNull()
      .default(true),

    ...timestamps,
  },
  (t) => [
    uniqueIndex('store_settings_one_row_idx').on(t.singleton),
    check('store_settings_singleton_is_one', sql`${t.singleton} = 1`),
    check(
      'store_settings_download_limit_positive',
      sql`${t.defaultDownloadLimit} > 0`,
    ),
    check(
      'store_settings_name_not_blank',
      sql`length(trim(${t.storeName})) > 0`,
    ),
  ],
);
