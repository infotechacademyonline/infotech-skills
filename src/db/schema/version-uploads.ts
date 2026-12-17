/**
 * version-uploads.ts
 * One row per attempt to publish a file from the admin panel.
 * Called by: the upload route, the worker that renders, the product page.
 *
 * WHY A TABLE AND NOT JUST A REQUEST. Rendering a workbook to page images
 * takes about two seconds a page - measured, not guessed: twenty pages is
 * forty-three seconds on a fast laptop and a two-hundred-page workbook is
 * past seven minutes. No HTTP request survives that, and no editor should
 * sit watching a spinner for it either.
 *
 * So the upload returns as soon as the bytes are in hand, and the work
 * carries on behind it. That only works if the work leaves a trace: this
 * row is what the panel polls, what tells somebody their upload failed
 * and why, and what stops a second attempt being started while the first
 * is still going.
 *
 * WHY NO VERSION ID UNTIL THE END. versions.service deliberately renders
 * BEFORE it writes the version row, so a workbook that cannot be rendered
 * is never published at all - the alternative is a product that sells and
 * opens to a blank reader. This table follows the same rule: versionId
 * stays null until the publish has completely succeeded, and a failed job
 * leaves no version behind to clean up.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';
import { users } from './auth';
import { products } from './catalog';
import { productVersions } from './product-assets';

/**
 * Where an upload has got to.
 *
 * 'running' is a separate state from 'queued' on purpose. A container that
 * restarts mid-render leaves a row stuck in 'running' with nothing working
 * on it, and a state that says only "not finished" cannot tell that apart
 * from a job that started a second ago. With startedAt beside it, a stuck
 * job is one that has been running longer than any render could take.
 */
export const versionUploadStatus = pgEnum('version_upload_status', [
  'queued',
  'running',
  'done',
  'failed',
]);

export const versionUploads = pgTable(
  'version_uploads',
  {
    id: primaryId(),

    productId: fkId('product_id').references(() => products.id, {
      onDelete: 'cascade',
    }),

    /**
     * Who uploaded it. NOT NULL and never cleared.
     *
     * The audit entry is the permanent record, but this column is what the
     * panel shows beside a failed job, and "somebody uploaded this and it
     * broke" is a worse message than naming them.
     */
    actorId: fkId('actor_id').references(() => users.id, {
      onDelete: 'restrict',
    }),

    /** What the file was called when it arrived. Shown while it renders. */
    filename: text('filename').notNull(),

    /** Optional second PDF uploaded with a workbook release. */
    answerSheetFilename: text('answer_sheet_filename'),
    answerSheetFileSizeBytes: integer('answer_sheet_file_size_bytes'),

    fileSizeBytes: integer('file_size_bytes').notNull(),

    versionLabel: text('version_label').notNull(),

    changelog: text('changelog'),

    /** Whether this should become the file buyers receive, once it works. */
    makeCurrent: boolean('make_current').notNull().default(true),

    status: versionUploadStatus('status').notNull().default('queued'),

    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),

    /**
     * How far the render got. Written as it goes so the panel can show
     * "page 34" rather than an unmoving bar.
     */
    pagesRendered: integer('pages_rendered').notNull().default(0),

    /**
     * Why it failed, in words an editor can act on - the VersionError
     * message where there is one, not a stack trace.
     */
    error: text('error'),

    /**
     * Set only when the publish completely succeeded.
     *
     * Nullable, and a real foreign key: a job that failed points at
     * nothing, and a version that is later deleted must not leave this
     * row pointing at a row that is gone.
     */
    versionId: uuid('version_id').references(() => productVersions.id, {
      onDelete: 'set null',
    }),

    ...timestamps,
  },
  (t) => [
    /* The panel asks "what is happening with this product" constantly. */
    index('version_uploads_product_idx').on(t.productId, t.createdAt),

    /* The worker asks "is there anything to do" constantly. */
    index('version_uploads_status_idx').on(t.status, t.createdAt),

    check('version_uploads_size_positive', sql`${t.fileSizeBytes} > 0`),

    /*
     * A finished job has to say how it finished. Without this, a bug that
     * sets 'done' without a version id produces a row claiming success
     * with nothing to show for it - which is exactly the class of silent
     * half-success this whole table exists to prevent.
     */
    check(
      'version_uploads_done_has_version',
      sql`${t.status} <> 'done' or ${t.versionId} is not null`,
    ),
    check(
      'version_uploads_failed_has_reason',
      sql`${t.status} <> 'failed' or ${t.error} is not null`,
    ),
  ],
);

export type VersionUpload = typeof versionUploads.$inferSelect;
