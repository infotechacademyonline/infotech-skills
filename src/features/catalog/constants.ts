/**
 * constants.ts
 * Fixed values the catalog feature agrees on.
 * Called by: schemas.ts, the service, and later the shop components.
 *
 * Here rather than inline so the shop page, the API and the tests cannot
 * disagree about what "page 2" means.
 */

/** Products per page in the shop grid. */
export const PRODUCTS_PER_PAGE = 12;

/** A hard ceiling, so a crafted `?perPage=100000` cannot ask for the lot. */
export const MAX_PRODUCTS_PER_PAGE = 48;

/**
 * The sort options from blueprint section 7 ("sort tabs: Popular / New /
 * Price").
 *
 * `popular` currently falls back to the editors' `sort_order`, because
 * nothing has been bought yet and there is no sales data to rank by. Naming
 * it honestly now means the shop's tab does not have to change when
 * phase 3 gives us orders to count.
 */
export const SORT_OPTIONS = [
  'popular',
  'newest',
  'price_asc',
  'price_desc',
] as const;

export type SortOption = (typeof SORT_OPTIONS)[number];

export const DEFAULT_SORT: SortOption = 'popular';

/** The formats a marketplace product can take. */
export const PRODUCT_TYPES = [
  'pdf',
  'bundle',
  'video_course',
  'file_pack',
] as const;

export type ProductType = (typeof PRODUCT_TYPES)[number];
