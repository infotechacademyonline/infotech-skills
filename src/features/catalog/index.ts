/**
 * index.ts
 * The catalog feature's public surface. Everything outside this folder
 * imports from here and from nowhere deeper.
 * Called by: src/app/&ast;&ast; pages and route handlers.
 *
 * Blueprint section 14: "No feature imports another feature's internals,
 * only its index.ts". The point is that catalog.repository.ts can be
 * rewritten, split or renamed without a single import elsewhere changing —
 * and that a page cannot reach past the service to run its own SQL, which is
 * how visibility rules get bypassed by accident.
 */
import { getDb } from '@/db';
import { createCatalogRepository } from './server/catalog.repository';
import { createCatalogService } from './server/catalog.service';

/*
 * Components are part of the public surface too. A page importing
 * '@/features/catalog/components/product-card' directly would be reaching
 * past this file, which is exactly the rule the header describes.
 */
export { Pagination } from './components/pagination';
export { PriceTag } from './components/price-tag';
export { LEVEL_LABELS, ProductCard } from './components/product-card';
export { ShopFilterBar } from './components/shop-filters';
export { TrackChip } from './components/track-chip';
export { PRODUCTS_PER_PAGE, SORT_OPTIONS, type SortOption } from './constants';
export {
  PRODUCT_LEVELS,
  parseShopFilters,
  type ShopFilters,
  shopFiltersSchema,
} from './schemas';
export {
  type CatalogService,
  type ShopPage,
  type ShopProduct,
  TrackNotFoundError,
  type TrackSummary,
} from './server/catalog.service';
export { shopHref, withoutFilter } from './url';

/*
 * Wired lazily, and cached for the process.
 *
 * Lazy because importing a type from this file must not open a database
 * connection. Cached because rebuilding the repository and service objects
 * on every request would allocate for no reason — they hold no per-request
 * state, only the shared pool.
 */
let cached: ReturnType<typeof createCatalogService> | undefined;

/** The catalog service, wired to the application's database. */
export function catalog() {
  cached ??= createCatalogService(createCatalogRepository(getDb()));
  return cached;
}
