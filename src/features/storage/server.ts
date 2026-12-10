import 'server-only';

/**
 * server.ts
 * The storage feature's server-side public surface.
 * Called by: the seed script now, the download route from 4.2.
 *
 * Mirrors the webhooks feature: one lazily-built singleton, plus an
 * `...IsConfigured()` predicate so a caller can answer "is this deployment
 * able to do downloads at all" without catching an exception.
 */
import { env } from '@/lib/env';
import { createS3Storage } from './server/s3.adapter';
import type { StoragePort } from './server/storage.port';

let cached: StoragePort | undefined;

/**
 * Has this deployment been given a bucket to talk to?
 *
 * All four are required together, which is the point of checking them as a
 * group: a bucket name without credentials is a 403 on every download, and
 * credentials without a bucket name is a crash on the first call. Either
 * half alone is a deployment that looks configured and is not.
 */
export function storageIsConfigured(): boolean {
  return Boolean(
    env.S3_BUCKET &&
      env.S3_REGION &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY,
  );
}

/** The private bucket. Throws if called when unconfigured. */
export function storage(): StoragePort {
  if (!storageIsConfigured()) {
    throw new Error(
      'S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are ' +
        'not all set, so there is no bucket to talk to. Call ' +
        'storageIsConfigured() before reaching for storage().',
    );
  }

  cached ??= createS3Storage({
    /* Non-null is safe: storageIsConfigured() just checked all four. */
    bucket: env.S3_BUCKET as string,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID as string,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY as string,
    endpoint: env.S3_ENDPOINT,
    publicEndpoint: env.S3_PUBLIC_ENDPOINT,
  });

  return cached;
}

export type { SignedDownloadRequest, StoragePort } from './server/storage.port';
export {
  SIGNED_URL_DEFAULT_SECONDS,
  SIGNED_URL_MAX_SECONDS,
  StorageError,
} from './server/storage.port';
