import 'server-only';

/**
 * server.ts
 * The reader, wired to the real database and bucket.
 * Called by: the reader page route.
 *
 * Note what is NOT here: the renderer. 4.5b put it in a module the
 * application imported and Turbopack tried to bundle a native Skia
 * binary into the serverless app. Serving a page needs a key, an
 * entitlement and a signature - no pdf.js, no canvas, nothing native.
 */
import { getDb } from '@/db';
import { createProductsForDownloads } from '@/features/downloads/server/products.lookup';
import { entitlements } from '@/features/entitlements/server';
import { storage, storageIsConfigured } from '@/features/storage/server';
import { versionsRepository } from '@/features/versions/server';
import { createPagesRepository } from './server/pages.repository';
import { createReaderService } from './server/reader.service';
import { markPage } from './watermark';

/** The reader needs a bucket for the same reason downloads do. */
export function readerIsConfigured(): boolean {
  return storageIsConfigured();
}

export function reader() {
  const db = getDb();

  return createReaderService({
    /*
     * The downloads feature's product lookup, reused on purpose. It
     * deliberately ignores `status` and `deleted_at`, because somebody
     * who bought a workbook that has since been withdrawn still owns it
     * - and a member reading one should not have it vanish mid-chapter
     * because marketing archived it this morning.
     */
    products: createProductsForDownloads(db),
    versions: versionsRepository(db),
    entitlements: entitlements(),
    pages: createPagesRepository(db),
    storage: storage(),
    mark: markPage,
  });
}

export type {
  OpeningDecision,
  PageDecision,
  ReaderDocumentRole,
  ReaderSize,
} from './server/reader.service';
export {
  isReaderSize,
  PAGE_URL_SECONDS,
  READER_SIZES,
} from './server/reader.service';
