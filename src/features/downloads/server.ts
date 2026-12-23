import 'server-only';

/**
 * server.ts
 * The downloads feature's server-side public surface.
 * Called by: the /api/download/[slug] route handler.
 */
import { getDb } from '@/db';
import { entitlements } from '@/features/entitlements/server';
import { stampPdf } from '@/features/stamping/stamp';
import { storage, storageIsConfigured } from '@/features/storage/server';
import { versionsRepository } from '@/features/versions/server';
import { createVersionFilesRepository } from '@/features/versions/server/version-files.repository';
import { createDownloadsRepository } from './server/downloads.repository';
import { createDownloadsService } from './server/downloads.service';
import { createProductsForDownloads } from './server/products.lookup';

/**
 * Can this deployment serve a download at all?
 *
 * Checked by the route before anything else, so a deployment without a
 * bucket answers 503 - "temporarily unable" - rather than 404. The
 * distinction matters: a 404 tells a paying customer their workbook does
 * not exist, which is both false and the kind of message that generates a
 * refund request rather than a support ticket.
 */
export function downloadsAreConfigured(): boolean {
  return storageIsConfigured();
}

/** The downloads service, wired to the paywall and the bucket. */
export function downloads() {
  const db = getDb();

  return createDownloadsService({
    products: createProductsForDownloads(db),
    versions: versionsRepository(db),
    files: createVersionFilesRepository(db),
    entitlements: entitlements(),
    storage: storage(),
    stamping: { stamp: stampPdf },
    events: createDownloadsRepository(db),
  });
}

/** For 4.4, and for support answering "how many times did they fetch it". */
export function downloadEventsRepository() {
  return createDownloadsRepository(getDb());
}

export type { DownloadDecision } from './server/downloads.service';
