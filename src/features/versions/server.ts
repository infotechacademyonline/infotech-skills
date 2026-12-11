import 'server-only';

/**
 * server.ts
 * The versions feature's server-side public surface.
 * Called by: scripts/publish-workbook.ts, and the admin panel later.
 *
 * Not cached in a module-level singleton, unlike the other features. This
 * one is used by a short-lived CLI process and, later, by an admin action
 * that runs rarely - so the saving would be nothing and the cache would
 * only hold a stale storage client across a credential change.
 */
import { getDb } from '@/db';
import type { Db } from '@/db/client';
import { buildPages } from '@/features/reader/pages.builder';
import { renderPages } from '@/features/reader/render';
import { createPagesRepository } from '@/features/reader/server/pages.repository';
import { storage, storageIsConfigured } from '@/features/storage/server';
import { createProductsForVersions } from './server/products.lookup';
import { createVersionsRepository } from './server/versions.repository';
import { createVersionsService } from './server/versions.service';

/**
 * The publishing service, on a database handle you supply.
 *
 * Exported separately because a CLI must be able to CLOSE its pool - the
 * app's `getDb()` keeps one alive deliberately, which in a short-lived
 * process means the script finishes its work and then hangs forever. The
 * seed script learned this the same way.
 */
export function versionsWith(db: Db) {
  if (!storageIsConfigured()) {
    throw new Error(
      'Publishing a version needs a bucket, and S3_* is not configured. ' +
        'Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.',
    );
  }

  const bucket = storage();
  const pageRows = createPagesRepository(db);

  return createVersionsService({
    repository: createVersionsRepository(db),
    products: createProductsForVersions(db),
    storage: bucket,
    pages: {
      build: (input) =>
        buildPages({ storage: bucket, render: renderPages }, input),
      save: async ({ versionId, pages }) => {
        await pageRows.createAll(pages.map((page) => ({ versionId, ...page })));
      },
    },
  });
}

/** The same thing, on the application's shared pool. */
export function versions() {
  return versionsWith(getDb());
}

/** Read-side helpers, for the CLI to report what is already published. */
export function versionsRepository(db?: Db) {
  return createVersionsRepository(db ?? getDb());
}

export type { VersionRow } from './server/versions.repository';
export type { PublishInput, PublishResult } from './server/versions.service';
export { VersionError } from './server/versions.service';
