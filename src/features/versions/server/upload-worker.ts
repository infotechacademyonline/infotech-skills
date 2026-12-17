/**
 * upload-worker.ts
 * Does the slow half of a panel upload: render, publish, record.
 * Called by: the admin upload route, immediately after it writes the job
 * row. Not a queue consumer - there is no queue, and this explains why.
 *
 * WHY NOT A QUEUE. A queue earns its keep when work must survive the
 * process that accepted it. Here it would need a broker, a consumer
 * process in the image, and its own deployment - real infrastructure for
 * a shop that publishes a handful of files a month. Instead the work runs
 * in the same long-lived container that took the upload, and the job row
 * carries the state a queue would have carried.
 *
 * WHAT THAT COSTS, STATED PLAINLY. If the container restarts mid-render,
 * the work is lost and the editor must upload again. That is a real
 * limitation, not an oversight. It is survivable because the job row says
 * 'running' rather than 'done' - the failure is visible and the sweep in
 * uploads.ts turns it into a readable message instead of a row that hangs
 * forever. Nothing half-published is left behind, because the publish
 * service writes the version row only after rendering has finished.
 *
 * If uploads ever become frequent enough that a lost render matters, the
 * replacement is a worker process reading the same table - which is why
 * the state lives in the table and not in this function.
 */
import type { Db } from '@/db/client';
import { audit } from '@/features/audit/server';
import { storage } from '@/features/storage/server';
import { versionsWith } from '../server';
import { createPagesPort } from './render-port';
import type { UploadsRepository } from './uploads';
import { VersionError } from './versions.service';

export interface UploadActor {
  id: string;
  email: string;
  role: string;
}

export interface RunUploadInput {
  jobId: string;
  productSlug: string;
  versionLabel: string;
  changelog: string | null;
  makeCurrent: boolean;
  body: Uint8Array;
  filename: string;
  answerSheet?: { body: Uint8Array; filename: string } | null;
  actor: UploadActor;
}

/**
 * Report progress at most this often.
 *
 * Every page would be one UPDATE per two seconds of work, which is
 * harmless at this volume but pointless: nobody reads a bar that moves in
 * single pages on a four-minute job, and the row is polled far less often
 * than that anyway.
 */
const PROGRESS_EVERY = 5;

export async function runUploadJob(
  db: Db,
  uploads: UploadsRepository,
  input: RunUploadInput,
): Promise<void> {
  await uploads.markRunning(input.jobId);

  try {
    const pages = createPagesPort(db, storage(), {
      onPage: async (pageNumber) => {
        if (pageNumber % PROGRESS_EVERY === 0) {
          await uploads.reportProgress(input.jobId, pageNumber);
        }
      },
    });

    const published = await versionsWith(db, pages).publish({
      productSlug: input.productSlug,
      versionLabel: input.versionLabel,
      body: input.body,
      filename: input.filename,
      ...(input.answerSheet === undefined
        ? {}
        : { answerSheet: input.answerSheet }),
      pageCount: null,
      changelog: input.changelog,
      makeCurrent: input.makeCurrent,
    });

    /*
     * The job is marked done BEFORE the audit entry, and that order is
     * deliberate - the opposite of the CLI's.
     *
     * In the CLI a person is standing there: if the audit write fails
     * they see it immediately. Here nobody is watching, and a job left
     * saying 'running' because the log write failed would send somebody
     * to upload a file that is already published. The publish is the
     * fact; the job row reports it; the audit entry records it; and a
     * failure in the last of those must not rewrite the first two.
     */
    await uploads.markDone(input.jobId, published.id);

    await audit(db).record({
      actor: input.actor,
      action: 'version.published',
      subject: { type: 'version', id: published.id },
      summary:
        `Uploaded ${published.versionLabel} of ${input.productSlug}` +
        (published.isCurrent
          ? ', and made it the current version'
          : ' as a draft'),
      details: {
        productSlug: input.productSlug,
        versionLabel: published.versionLabel,
        isCurrent: published.isCurrent,
        fileSizeBytes: published.fileSizeBytes,
        checksumSha256: published.checksumSha256,
        pageCount: published.pageCount ?? null,
        via: 'admin-panel',
      },
    });
  } catch (error) {
    /*
     * A VersionError is an expected refusal and already says something an
     * editor can act on ("that file is named .pdf but does not begin like
     * one"). Anything else is a surprise, and its message is shown rather
     * than swallowed - an upload that failed for a reason nobody can see
     * is the thing that makes people stop trusting the panel.
     */
    const message =
      error instanceof VersionError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'The upload failed for an unknown reason.';

    await uploads.markFailed(input.jobId, message);
  }
}
