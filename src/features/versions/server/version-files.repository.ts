/**
 * version-files.repository.ts
 * The files that make up one release, as rows rather than columns.
 * Called by: admin actions for the Files tab, and the download service.
 *
 * product_versions holds a workbook and an answer sheet as two fixed
 * sets of columns. That shape cannot hold a third file, cannot say who
 * each file is for, and cannot be reordered. product_version_files can,
 * and this is the only way in and out of it.
 *
 * Two rules live here rather than in a form, because a form is not in
 * the path when somebody posts to the action directly:
 *
 *  - the workbook cannot be deleted. It is what was bought.
 *  - the workbook and the answer sheet are one apiece. The database
 *    says so too, with a partial unique index; this just fails earlier
 *    and in words.
 */
import { and, asc, eq, inArray, max, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { FileAudience, VersionDocumentRole } from '@/db/schema';
import { productVersionFiles } from '@/db/schema';

export interface VersionFileRow {
  id: string;
  versionId: string;
  role: VersionDocumentRole;
  label: string;
  storageKey: string;
  filename: string;
  fileSizeBytes: number | null;
  pageCount: number | null;
  audience: FileAudience;
  sortOrder: number;
}

export interface NewVersionFile {
  /**
   * Minted by the caller, because the storage key is built from it and
   * the bytes go to the bucket before this row exists. Letting the
   * database generate it would leave the key pointing at an id that is
   * not the row's - which works, and makes an object impossible to
   * trace back to its row when somebody is trying to.
   */
  id: string;
  versionId: string;
  label: string;
  storageKey: string;
  filename: string;
  fileSizeBytes: number;
  pageCount?: number | null;
  checksumSha256?: string | null;
  audience: FileAudience;
}

/** Thrown for the rules above, so a caller can say which one was broken. */
export class VersionFileError extends Error {}

export function createVersionFilesRepository(db: Db) {
  /*
   * Listed rather than select(): adding a column to the table should not
   * silently widen what every caller receives. checksum is deliberately
   * absent - nothing that reads files needs it, and it is the one column
   * here that is cheap to leak and useless to display.
   */
  const columns = {
    id: productVersionFiles.id,
    versionId: productVersionFiles.versionId,
    role: productVersionFiles.role,
    label: productVersionFiles.label,
    storageKey: productVersionFiles.storageKey,
    filename: productVersionFiles.filename,
    fileSizeBytes: productVersionFiles.fileSizeBytes,
    pageCount: productVersionFiles.pageCount,
    audience: productVersionFiles.audience,
    sortOrder: productVersionFiles.sortOrder,
  };

  return {
    /**
     * One release's files, in the order buyers receive them.
     *
     * Ordered by sort_order then id: two files can share a sort order
     * after a half-finished reorder, and without the tiebreak the list
     * would shuffle between page loads for no visible reason.
     */
    async listForVersion(versionId: string): Promise<VersionFileRow[]> {
      return db
        .select(columns)
        .from(productVersionFiles)
        .where(eq(productVersionFiles.versionId, versionId))
        .orderBy(
          asc(productVersionFiles.sortOrder),
          asc(productVersionFiles.id),
        );
    },

    /** One file, for the download path, which is given only its id. */
    async byId(fileId: string): Promise<VersionFileRow | null> {
      const [row] = await db
        .select(columns)
        .from(productVersionFiles)
        .where(eq(productVersionFiles.id, fileId))
        .limit(1);

      return row ?? null;
    },

    /**
     * Add an extra: a lab file, a template, a bonus chapter.
     *
     * Only ever an extra. The workbook and the answer sheet are written
     * by the release upload, which has the bytes, the page count and the
     * checksum to go with them; letting this add one would make a second
     * way for those to exist, and the two ways would disagree.
     */
    async addExtra(input: NewVersionFile): Promise<VersionFileRow> {
      return db.transaction(async (tx) => {
        /*
         * Appended after whatever is already there. Read inside the
         * transaction so two staff adding a file at once cannot both
         * take the same place in the order.
         */
        const [last] = await tx
          .select({ highest: max(productVersionFiles.sortOrder) })
          .from(productVersionFiles)
          .where(eq(productVersionFiles.versionId, input.versionId));

        const [row] = await tx
          .insert(productVersionFiles)
          .values({
            id: input.id,
            versionId: input.versionId,
            role: 'extra',
            label: input.label,
            storageKey: input.storageKey,
            filename: input.filename,
            fileSizeBytes: input.fileSizeBytes,
            pageCount: input.pageCount ?? null,
            checksumSha256: input.checksumSha256 ?? null,
            audience: input.audience,
            sortOrder: (last?.highest ?? -1) + 1,
          })
          .returning(columns);

        if (!row) throw new Error('Inserting a version file returned no row.');

        return row;
      });
    },

    /**
     * Remove a file. The workbook is refused: a release without one is a
     * product that takes money and delivers nothing.
     */
    async remove(fileId: string): Promise<VersionFileRow> {
      return db.transaction(async (tx) => {
        const [file] = await tx
          .select(columns)
          .from(productVersionFiles)
          .where(eq(productVersionFiles.id, fileId))
          .limit(1);

        if (!file) throw new VersionFileError('That file is already gone.');

        if (file.role === 'workbook')
          throw new VersionFileError(
            'The main workbook cannot be removed. Upload a new release to replace it.',
          );

        await tx
          .delete(productVersionFiles)
          .where(eq(productVersionFiles.id, fileId));

        return file;
      });
    },

    /** Who may open one file. */
    async setAudience(
      fileId: string,
      audience: FileAudience,
    ): Promise<VersionFileRow> {
      const [row] = await db
        .update(productVersionFiles)
        .set({ audience, updatedAt: new Date() })
        .where(eq(productVersionFiles.id, fileId))
        .returning(columns);

      if (!row) throw new VersionFileError('That file is no longer there.');

      return row;
    },

    /**
     * Put the files in the given order.
     *
     * The ids are checked against the release before anything moves. A
     * list that is missing a file, or names one from another release,
     * would otherwise renumber part of the order and leave the rest
     * where it was - which reads as a reorder that half worked.
     */
    async reorder(versionId: string, orderedIds: string[]): Promise<void> {
      if (orderedIds.length === 0) return;

      await db.transaction(async (tx) => {
        const present = await tx
          .select({ id: productVersionFiles.id })
          .from(productVersionFiles)
          .where(eq(productVersionFiles.versionId, versionId));

        const here = new Set(present.map((row) => row.id));

        if (
          orderedIds.length !== here.size ||
          !orderedIds.every((id) => here.has(id))
        )
          throw new VersionFileError(
            'That order does not match this release. Reload and try again.',
          );

        /*
         * One statement, not one per file. A loop of updates leaves the
         * order half-applied if anything fails midway, and this runs
         * while somebody is watching a list redraw.
         */
        await tx
          .update(productVersionFiles)
          .set({
            sortOrder: sql`case ${productVersionFiles.id} ${sql.join(
              orderedIds.map(
                (id, index) => sql`when ${id}::uuid then ${index}::integer`,
              ),
              sql` `,
            )} end`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(productVersionFiles.versionId, versionId),
              inArray(productVersionFiles.id, orderedIds),
            ),
          );
      });
    },
  };
}

export type VersionFilesRepository = ReturnType<
  typeof createVersionFilesRepository
>;
