/**
 * uploads.ts
 * The row that tracks a panel upload, and the worker that completes it.
 * Called by: the admin upload route, and the product page that polls it.
 *
 * The shape of this, and why
 * --------------------------
 * Rendering is slow - about two seconds a page, measured. The request
 * that receives the file cannot wait for it, so it writes a row, starts
 * the work, and returns. Everything an editor later sees about that
 * upload comes from the row.
 *
 * The rule the whole file is built around: A JOB NEVER REPORTS SUCCESS IT
 * DID NOT HAVE. 'done' is written only after the publish service returns
 * a version, and the database refuses a 'done' row with no version id. A
 * crash leaves 'running', which is honest, rather than 'done', which
 * would be a lie nobody would think to check.
 */
import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { versionUploads } from '@/db/schema';

export interface StartUploadInput {
  productId: string;
  actorId: string;
  filename: string;
  answerSheetFilename?: string | null;
  answerSheetFileSizeBytes?: number | null;
  fileSizeBytes: number;
  versionLabel: string;
  changelog: string | null;
  makeCurrent: boolean;
}

/**
 * How long a render may run before we call it dead.
 *
 * A 200-page workbook is about seven minutes, so this has to clear that
 * with room to spare on a container slower than a laptop. Twenty-five
 * minutes is not a guess about rendering; it is "nothing legitimate takes
 * this long, so the process that owned it is gone".
 */
export const STALE_AFTER_MS = 25 * 60 * 1000;

export function createUploadsRepository(db: Db) {
  return {
    async start(input: StartUploadInput): Promise<string> {
      const [row] = await db
        .insert(versionUploads)
        .values({
          productId: input.productId,
          actorId: input.actorId,
          filename: input.filename,
          answerSheetFilename: input.answerSheetFilename ?? null,
          answerSheetFileSizeBytes: input.answerSheetFileSizeBytes ?? null,
          fileSizeBytes: input.fileSizeBytes,
          versionLabel: input.versionLabel,
          changelog: input.changelog,
          makeCurrent: input.makeCurrent,
          status: 'queued',
        })
        .returning({ id: versionUploads.id });

      if (!row) throw new Error('could not record the upload');
      return row.id;
    },

    async markRunning(id: string): Promise<void> {
      await db
        .update(versionUploads)
        .set({ status: 'running', startedAt: new Date() })
        .where(eq(versionUploads.id, id));
    },

    async reportProgress(id: string, pagesRendered: number): Promise<void> {
      await db
        .update(versionUploads)
        .set({ pagesRendered })
        .where(eq(versionUploads.id, id));
    },

    async markDone(id: string, versionId: string): Promise<void> {
      await db
        .update(versionUploads)
        .set({ status: 'done', versionId, finishedAt: new Date() })
        .where(eq(versionUploads.id, id));
    },

    async markFailed(id: string, error: string): Promise<void> {
      await db
        .update(versionUploads)
        .set({
          status: 'failed',
          /* Never empty: the database refuses a failure with no reason. */
          error: error.trim() === '' ? 'It failed, with no message.' : error,
          finishedAt: new Date(),
        })
        .where(eq(versionUploads.id, id));
    },

    /** Most recent first, for the panel. */
    listForProduct(productId: string, limit = 5) {
      return db
        .select({
          id: versionUploads.id,
          filename: versionUploads.filename,
          answerSheetFilename: versionUploads.answerSheetFilename,
          versionLabel: versionUploads.versionLabel,
          status: versionUploads.status,
          pagesRendered: versionUploads.pagesRendered,
          error: versionUploads.error,
          createdAt: versionUploads.createdAt,
          startedAt: versionUploads.startedAt,
        })
        .from(versionUploads)
        .where(eq(versionUploads.productId, productId))
        .orderBy(desc(versionUploads.createdAt))
        .limit(limit);
    },

    /** Is something already in flight for this product? */
    async hasActive(productId: string): Promise<boolean> {
      const rows = await db
        .select({ id: versionUploads.id, status: versionUploads.status })
        .from(versionUploads)
        .where(eq(versionUploads.productId, productId))
        .orderBy(desc(versionUploads.createdAt))
        .limit(5);

      return rows.some((r) => r.status === 'queued' || r.status === 'running');
    },

    /**
     * Jobs whose process died: still 'running' long after anything could
     * legitimately still be rendering.
     *
     * Swept rather than left alone because a stuck 'running' row blocks
     * the next upload for that product - hasActive cannot tell a dead job
     * from a live one, and should not try to.
     */
    async failStale(now: Date = new Date()): Promise<number> {
      const cutoff = new Date(now.getTime() - STALE_AFTER_MS);

      const result = await db
        .update(versionUploads)
        .set({
          status: 'failed',
          error:
            'The server restarted while this was rendering. Upload it again.',
          finishedAt: now,
        })
        .where(
          and(
            eq(versionUploads.status, 'running'),
            lt(versionUploads.startedAt, cutoff),
          ),
        );

      return result.count ?? 0;
    },
  };
}

export type UploadsRepository = ReturnType<typeof createUploadsRepository>;
