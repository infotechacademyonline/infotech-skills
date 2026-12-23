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
import { storage, storageIsConfigured } from '@/features/storage/server';
import { createProductsForVersions } from './server/products.lookup';
import { createVersionFilesRepository } from './server/version-files.repository';
import { createVersionsRepository } from './server/versions.repository';
import {
  createVersionsService,
  type PagesForVersions,
} from './server/versions.service';

/**
 * The publishing service, on a database handle you supply.
 *
 * Exported separately because a CLI must be able to CLOSE its pool - the
 * app's `getDb()` keeps one alive deliberately, which in a short-lived
 * process means the script finishes its work and then hangs forever. The
 * seed script learned this the same way.
 */
/**
 * The page renderer is passed IN, never imported here, and the reason is
 * a build failure rather than taste.
 *
 * This module is imported by the application - the downloads feature
 * reaches it for `versionsRepository` - so anything it imports is pulled
 * into the Next build. Wiring the renderer here dragged
 * `@napi-rs/canvas` with it, and Turbopack cannot bundle a native Skia
 * binary: "non-ecmascript placeable asset", and the production build and
 * the container image both failed. The local build passed, which is its
 * own lesson about what "builds fine" means.
 *
 * 4.5a's note said rendering belongs in a CLI on a trusted machine and
 * not on a serverless host. Taking it as an argument is what makes that
 * true rather than merely written down: the publish script supplies a
 * real renderer, and nothing that serves a request can supply one by
 * accident.
 */
export function versionsWith(db: Db, pages: PagesForVersions) {
  if (!storageIsConfigured()) {
    throw new Error(
      'Publishing a version needs a bucket, and S3_* is not configured. ' +
        'Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.',
    );
  }

  return createVersionsService({
    repository: createVersionsRepository(db),
    products: createProductsForVersions(db),
    storage: storage(),
    pages,
  });
}

/** Read-side helpers, for the CLI to report what is already published. */
export function versionsRepository(db?: Db) {
  return createVersionsRepository(db ?? getDb());
}

/** The files that make up one release, on a handle you supply. */
export function versionFilesRepository(db?: Db) {
  return createVersionFilesRepository(db ?? getDb());
}

export type { VersionFileRow } from './server/version-files.repository';
export type { VersionRow } from './server/versions.repository';
export type { PublishInput, PublishResult } from './server/versions.service';
export { VersionError } from './server/versions.service';
