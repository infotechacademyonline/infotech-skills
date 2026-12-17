import 'server-only';

/**
 * pages.repository.ts
 * Writing and counting the page rows behind a version.
 * Called by: the page builder (publish time) and, later, the reader.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { productVersionPages, type VersionDocumentRole } from '@/db/schema';

export interface NewPage {
  versionId: string;
  documentRole?: VersionDocumentRole;
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  text: string;
}

export function createPagesRepository(db: Db) {
  return {
    /**
     * Insert every page of a version in one statement.
     *
     * One statement rather than a loop, because a half-inserted workbook
     * is worse than none: the reader would show "14 pages" and 404 on
     * page 9. A single INSERT is one transaction by default, so either
     * the whole version has pages or it has none.
     */
    async createAll(pages: NewPage[]): Promise<number> {
      if (pages.length === 0) {
        return 0;
      }

      const rows = await db
        .insert(productVersionPages)
        .values(pages)
        .returning({ id: productVersionPages.id });

      return rows.length;
    },

    /**
     * One page of one version, or null.
     *
     * The reader asks this before signing anything, so that page 400 of a
     * 12-page workbook is a 404 rather than a signed URL to an object
     * that is not there - which the bucket would answer with its own XML
     * error, in the member's browser, where it means nothing to them.
     */
    async findPage(
      versionId: string,
      pageNumber: number,
      documentRole: VersionDocumentRole = 'workbook',
    ) {
      const [row] = await db
        .select({
          pageNumber: productVersionPages.pageNumber,
          widthPt: productVersionPages.widthPt,
          heightPt: productVersionPages.heightPt,
        })
        .from(productVersionPages)
        .where(
          and(
            eq(productVersionPages.versionId, versionId),
            eq(productVersionPages.documentRole, documentRole),
            eq(productVersionPages.pageNumber, pageNumber),
          ),
        )
        .limit(1);

      return row ?? null;
    },

    async listForVersion(
      versionId: string,
      documentRole: VersionDocumentRole = 'workbook',
    ) {
      return db
        .select({
          pageNumber: productVersionPages.pageNumber,
          widthPt: productVersionPages.widthPt,
          heightPt: productVersionPages.heightPt,
        })
        .from(productVersionPages)
        .where(
          and(
            eq(productVersionPages.versionId, versionId),
            eq(productVersionPages.documentRole, documentRole),
          ),
        )
        .orderBy(asc(productVersionPages.pageNumber));
    },
  };
}
