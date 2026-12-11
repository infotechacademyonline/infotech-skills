import 'server-only';

/**
 * pages.repository.ts
 * Writing and counting the page rows behind a version.
 * Called by: the page builder (publish time) and, later, the reader.
 */
import { asc, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { productVersionPages } from '@/db/schema';

export interface NewPage {
  versionId: string;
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

    async listForVersion(versionId: string) {
      return db
        .select({
          pageNumber: productVersionPages.pageNumber,
          widthPt: productVersionPages.widthPt,
          heightPt: productVersionPages.heightPt,
        })
        .from(productVersionPages)
        .where(eq(productVersionPages.versionId, versionId))
        .orderBy(asc(productVersionPages.pageNumber));
    },
  };
}
