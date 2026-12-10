/**
 * downloads.ts
 * One row per time somebody fetched a file.
 * Called by: src/db/schema/index.ts, the downloads service, 4.4's limits.
 *
 * Blueprint section 12. This table has three jobs and they pull in different
 * directions, so it is worth saying which won:
 *
 *   1. counting   4.4 enforces a download limit, which needs a count per
 *                 person per workbook over a window.
 *   2. support    "I downloaded it and the file was corrupt" is answerable
 *                 only if we know WHICH version they got.
 *   3. evidence   a chargeback argued as "I never received anything" is
 *                 met by a timestamped row.
 *
 * What it deliberately does NOT store
 * -----------------------------------
 * No IP address and no user agent. Both are tempting for abuse detection and
 * both are personal data under GDPR, which means a retention policy, an
 * erasure path and a lawful basis - three obligations for a feature nobody
 * has asked for yet. A download limit works perfectly well counting rows per
 * user, and the day genuine abuse detection is needed is the day to decide
 * what it may store and for how long.
 *
 * A row here is HISTORY, not permission. An entitlement says what somebody
 * may do now; this says what already happened, and nothing can make it
 * un-happen.
 */
import { index, pgTable, uuid } from 'drizzle-orm/pg-core';
import { primaryId, timestamps } from './_columns';
import { users } from './auth';
import { products } from './catalog';
import { productVersions } from './product-assets';

export const downloadEvents = pgTable(
  'download_events',
  {
    id: primaryId(),

    /*
     * `on delete set null`, matching `orders.user_id` rather than
     * `entitlements.user_id`.
     *
     * The difference is the whole GDPR design of this schema: erasing an
     * account must take its PERMISSIONS (entitlements cascade) without
     * destroying the RECORD of what happened (orders, and now downloads,
     * set null). A deleted account's download count stops mattering, while
     * "this file was fetched 14 times in March" remains true and may still
     * be needed to answer a chargeback.
     *
     * Nullable, so not `fkId`.
     */
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    /*
     * Cascade from products, like product_versions. A product is
     * soft-deleted in practice - `deleted_at`, because an invoice from 2026
     * must still be nameable in 2030 - so this cascade only fires if
     * somebody hard-deletes a row, at which point its download history is
     * meaningless anyway.
     */
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),

    /*
     * WHICH release they got, and the reason this column exists at all.
     * "The workbook is wrong on page 12" is a different conversation
     * depending on whether they downloaded 1.0 or 1.2, and without this
     * there is no way to tell - the current version changes under them.
     */
    versionId: uuid('version_id')
      .notNull()
      .references(() => productVersions.id, { onDelete: 'cascade' }),

    ...timestamps,
  },
  (t) => [
    /*
     * The index 4.4 will count on: "how many times has THIS user fetched
     * THIS workbook recently". Column order matters - user and product
     * first because they are equality matches, created_at last because it
     * is a range. The reverse order cannot serve the same query.
     */
    index('download_events_user_product_idx').on(
      t.userId,
      t.productId,
      t.createdAt,
    ),

    /* For support, reading one workbook's history across customers. */
    index('download_events_version_idx').on(t.versionId, t.createdAt),
  ],
);
