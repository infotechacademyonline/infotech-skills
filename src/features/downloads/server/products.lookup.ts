import 'server-only';

/**
 * products.lookup.ts
 * What a download needs to know about a product: its id, its title for the
 * filename, and how many times one buyer may take it.
 * Called by: src/features/downloads/server.ts.
 *
 * Its own query rather than catalog's, for the same reason the versions
 * feature has one: catalog answers "what should a VISITOR see", which hides
 * drafts and soft-deleted products. That is the wrong filter here.
 *
 * Somebody who bought a workbook that has since been withdrawn from sale
 * still owns it, and 2.4 already decided the library keeps listing it.
 * Refusing the download would make "withdrawn from sale" and "taken away
 * from you" the same thing, which they are not.
 */
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { products } from '@/db/schema';

export function createProductsForDownloads(db: Db) {
  return {
    async findBySlug(slug: string) {
      const [row] = await db
        .select({
          id: products.id,
          title: products.title,
          downloadLimit: products.downloadLimit,
        })
        .from(products)
        .where(eq(products.slug, slug))
        .limit(1);

      return row ?? null;
    },
  };
}
