import 'server-only';

/**
 * products.lookup.ts
 * The one question publishing asks about a product: does this slug exist?
 * Called by: src/features/versions/server.ts.
 *
 * A four-line query in its own file rather than an import from the catalog
 * feature, and the reason is the working rule that no feature reaches into
 * another's internals. Catalog's service answers "what should a visitor
 * see", which is a different question with different rules - it hides
 * drafts and soft-deleted products, and publishing a new version of a
 * withdrawn workbook is a legitimate thing to do.
 *
 * So this deliberately does NOT filter on published or deleted. An editor
 * fixing a typo in a workbook that is currently off sale is exactly who
 * this is for.
 */
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { products } from '@/db/schema';

export function createProductsForVersions(db: Db) {
  return {
    async findIdBySlug(slug: string) {
      const [row] = await db
        .select({
          id: products.id,
          title: products.title,
          includesAnswerSheet: products.includesAnswerSheet,
        })
        .from(products)
        .where(eq(products.slug, slug))
        .limit(1);

      return row ?? null;
    },
  };
}
