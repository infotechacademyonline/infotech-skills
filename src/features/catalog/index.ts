/**
 * index.ts
 * The catalog feature's CLIENT-SAFE public surface: components, schemas,
 * constants, URL helpers and types.
 * Called by: src/app/&ast;&ast; pages, and client components.
 *
 * Blueprint section 14: "No feature imports another feature's internals,
 * only its index.ts". So catalog.repository.ts can be renamed or rewritten
 * without a single import elsewhere changing, and a page cannot reach past
 * the service to run its own SQL - which is how visibility rules get
 * bypassed by accident.
 *
 * ---------------------------------------------------------------------
 * Why catalog() is NOT exported here
 * ---------------------------------------------------------------------
 * It used to be, and it broke the build the moment a client component
 * imported a type from this file:
 *
 *   Module not found: Can't resolve 'diagnostics_channel'
 *
 * `diagnostics_channel` is a Node built-in that postgres.js uses, and the
 * browser has no such thing. The chain was: mobile-nav.tsx ('use client')
 * -> this barrel -> catalog() -> getDb() -> postgres. A bundler follows
 * every import in a file it pulls in, so one type import dragged the
 * entire database driver towards the browser.
 *
 * The lesson generalises: a barrel is a single import graph, and mixing
 * server-only and client-safe exports in one makes every consumer pay for
 * the server half. The fix is the split you see here - this file holds
 * what can run anywhere, and ./server holds what must not leave the
 * server. Types are fine either way, because `import type` is erased
 * before the bundler ever sees it.
 */
export { Pagination } from './components/pagination';
export { PriceTag } from './components/price-tag';
export { ProductCard } from './components/product-card';
export { ProductCover } from './components/product-cover';
export { ShopFilterRail, ShopSearchForm } from './components/shop-filters';
export { TrackChip } from './components/track-chip';
export {
  PRODUCT_TYPES,
  PRODUCTS_PER_PAGE,
  type ProductType,
  SORT_OPTIONS,
  type SortOption,
} from './constants';
export { LEVEL_LABELS, PRODUCT_TYPE_LABELS } from './labels';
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
