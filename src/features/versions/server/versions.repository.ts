import 'server-only';

/**
 * versions.repository.ts
 * Writing and reading one release of a product's file.
 * Called by: the versions service. Nothing else talks to these tables.
 *
 * The one genuinely tricky write in this feature is promoting a version to
 * current, and the difficulty is a constraint rather than a conflict:
 * `product_versions_one_current_idx` is a PARTIAL unique index over
 * `(product_id) where is_current`, so a product may have many versions and
 * at most one current one.
 *
 * That means "insert the new current version" cannot be a single statement.
 * The old row has to be demoted first, and both have to happen in ONE
 * transaction - because between them the product has no current version, and
 * a download route reading in that window would tell a paying customer their
 * workbook does not exist.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { productVersionFiles, productVersions } from '@/db/schema';

export interface VersionRow {
  id: string;
  productId: string;
  versionLabel: string;
  storageKey: string;
  fileSizeBytes: number | null;
  pageCount: number | null;
  checksumSha256: string | null;
  answerSheetStorageKey?: string | null;
  answerSheetFilename?: string | null;
  answerSheetFileSizeBytes?: number | null;
  answerSheetPageCount?: number | null;
  answerSheetChecksumSha256?: string | null;
  changelog: string | null;
  isCurrent: boolean;
  publishedAt: Date | null;
}

export interface NewVersion {
  id: string;
  productId: string;
  versionLabel: string;
  storageKey: string;
  /**
   * What staff called the workbook file. Stored on the file row rather
   * than on the version, because the version's storage key ends in
   * "file.pdf" for every product alike and tells a buyer nothing.
   */
  filename: string;
  fileSizeBytes: number;
  checksumSha256: string;
  answerSheetStorageKey?: string | null;
  answerSheetFilename?: string | null;
  answerSheetFileSizeBytes?: number | null;
  answerSheetPageCount?: number | null;
  answerSheetChecksumSha256?: string | null;
  pageCount?: number | null;
  changelog?: string | null;
  makeCurrent: boolean;
}

export function createVersionsRepository(db: Db) {
  /*
   * Listed once rather than `select()`, the same rule the orders and
   * sessions repositories follow: adding a column to the table should never
   * silently widen what a caller receives.
   */
  const columns = {
    id: productVersions.id,
    productId: productVersions.productId,
    versionLabel: productVersions.versionLabel,
    storageKey: productVersions.storageKey,
    fileSizeBytes: productVersions.fileSizeBytes,
    pageCount: productVersions.pageCount,
    checksumSha256: productVersions.checksumSha256,
    answerSheetStorageKey: productVersions.answerSheetStorageKey,
    answerSheetFilename: productVersions.answerSheetFilename,
    answerSheetFileSizeBytes: productVersions.answerSheetFileSizeBytes,
    answerSheetPageCount: productVersions.answerSheetPageCount,
    answerSheetChecksumSha256: productVersions.answerSheetChecksumSha256,
    changelog: productVersions.changelog,
    isCurrent: productVersions.isCurrent,
    publishedAt: productVersions.publishedAt,
  };

  return {
    /** A fresh uuidv7, from the same generator the column default uses. */
    async nextId(): Promise<string> {
      const [row] = await db.execute<{ id: string }>(
        sql`select uuidv7()::text as id`,
      );

      if (!row?.id) {
        throw new Error('The database did not return an id.');
      }

      return row.id;
    },

    /**
     * Insert a version, demoting the previous current one if asked.
     *
     * Both writes share a transaction for the reason in the file comment:
     * the gap between them is a moment with no current version, and nobody
     * should be able to read it.
     */
    async create(input: NewVersion): Promise<VersionRow> {
      return db.transaction(async (tx) => {
        if (input.makeCurrent) {
          /*
           * Scoped to this product and to rows that ARE current. Without the
           * second condition this rewrites `updated_at` on every historical
           * version of the workbook, which is a quiet way to destroy the
           * only record of when each release was actually published.
           */
          await tx
            .update(productVersions)
            .set({ isCurrent: false })
            .where(
              and(
                eq(productVersions.productId, input.productId),
                eq(productVersions.isCurrent, true),
              ),
            );
        }

        const [row] = await tx
          .insert(productVersions)
          .values({
            id: input.id,
            productId: input.productId,
            versionLabel: input.versionLabel,
            storageKey: input.storageKey,
            fileSizeBytes: input.fileSizeBytes,
            checksumSha256: input.checksumSha256,
            answerSheetStorageKey: input.answerSheetStorageKey ?? null,
            answerSheetFilename: input.answerSheetFilename ?? null,
            answerSheetFileSizeBytes: input.answerSheetFileSizeBytes ?? null,
            answerSheetPageCount: input.answerSheetPageCount ?? null,
            answerSheetChecksumSha256: input.answerSheetChecksumSha256 ?? null,
            pageCount: input.pageCount ?? null,
            changelog: input.changelog ?? null,
            isCurrent: input.makeCurrent,
            /*
             * Published now, and only when it becomes current. A version
             * uploaded but not promoted is a draft: it has bytes in the
             * bucket and has never been offered to anybody.
             */
            publishedAt: input.makeCurrent ? new Date() : null,
          })
          .returning(columns);

        if (!row) {
          throw new Error('Inserting a product version returned no row.');
        }

        /*
         * The same release, written again as one row per file.
         *
         * product_version_files was introduced with a backfill and then
         * left with nothing writing to it, so every release uploaded
         * after that migration would have been missing from it - the
         * table would have looked complete and quietly described only
         * the past. These two inserts are what keep it true.
         *
         * Inside the version's own transaction: a release whose files
         * did not record is not a release, and committing the version
         * without them would leave a workbook the Files tab cannot see.
         */
        await tx.insert(productVersionFiles).values([
          {
            versionId: row.id,
            role: 'workbook' as const,
            storageKey: input.storageKey,
            filename: input.filename,
            fileSizeBytes: input.fileSizeBytes,
            pageCount: input.pageCount ?? null,
            checksumSha256: input.checksumSha256,
            /* The workbook is the thing bought, and what members read. */
            audience: 'buyers_and_members' as const,
            sortOrder: 0,
          },
          ...(input.answerSheetStorageKey
            ? [
                {
                  versionId: row.id,
                  role: 'answer_sheet' as const,
                  storageKey: input.answerSheetStorageKey,
                  filename: input.answerSheetFilename || 'answer-sheet.pdf',
                  fileSizeBytes: input.answerSheetFileSizeBytes ?? null,
                  pageCount: input.answerSheetPageCount ?? null,
                  checksumSha256: input.answerSheetChecksumSha256 ?? null,
                  /*
                   * Buyers only. Members read online, and the answer
                   * sheet is the file that distinction was made for.
                   */
                  audience: 'buyers_only' as const,
                  sortOrder: 1,
                },
              ]
            : []),
        ]);

        return row;
      });
    },

    /** Every version of one product, newest first. */
    async listForProduct(productId: string): Promise<VersionRow[]> {
      return db
        .select(columns)
        .from(productVersions)
        .where(eq(productVersions.productId, productId))
        .orderBy(sql`${productVersions.createdAt} desc`);
    },

    /** The version a download should serve, or null if nothing is published. */
    async findCurrent(productId: string): Promise<VersionRow | null> {
      const [row] = await db
        .select(columns)
        .from(productVersions)
        .where(
          and(
            eq(productVersions.productId, productId),
            eq(productVersions.isCurrent, true),
          ),
        )
        .limit(1);

      return row ?? null;
    },
  };
}
