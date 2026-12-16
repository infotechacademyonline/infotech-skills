/**
 * url.ts
 * Builds /shop URLs from filters.
 * Called by: the filter bar, the pager, the empty state's "clear" link.
 *
 * Why this matters more than it looks
 * -----------------------------------
 * Every filter in this shop is a LINK, not a click handler. Choosing a
 * track changes the URL; the server renders the result. That means filtered
 * views can be bookmarked, shared, opened in a new tab, reached with the
 * back button, and indexed by Google — none of which is true of filters
 * held in React state.
 *
 * It also means the shop grid needs no client-side JavaScript at all, so it
 * works while the page is still loading and on a bad connection.
 *
 * Defaults are omitted from the URL. `/shop` and
 * `/shop?sort=popular&page=1&perPage=12` show the same thing, and only one
 * of them should exist — two URLs for one page splits search rankings and
 * makes caching worse.
 */
import { DEFAULT_SORT, PRODUCTS_PER_PAGE } from './constants';
import type { ShopFilters } from './schemas';

export type ShopHrefOverrides = Partial<{
  track: string | undefined;
  level: string | undefined;
  type: ShopFilters['type'];
  q: string | undefined;
  sort: ShopFilters['sort'];
  page: number;
  perPage: number;
}>;

export function shopHref(
  current: ShopFilters,
  overrides: ShopHrefOverrides = {},
): string {
  const next = { ...current, ...overrides };

  /*
   * Changing a filter returns to page 1 unless the caller asked for a
   * specific page. Without this, narrowing from 40 results to 3 while on
   * page 3 lands the shopper on an empty grid that looks like a bug.
   */
  const page = 'page' in overrides ? next.page : 1;

  const params = new URLSearchParams();
  if (next.track) params.set('track', next.track);
  if (next.level) params.set('level', next.level);
  if (next.type) params.set('type', next.type);
  if (next.q) params.set('q', next.q);
  if (next.sort !== DEFAULT_SORT) params.set('sort', next.sort);
  if (page > 1) params.set('page', String(page));
  if (next.perPage !== PRODUCTS_PER_PAGE)
    params.set('perPage', String(next.perPage));

  const query = params.toString();
  return query ? `/shop?${query}` : '/shop';
}

/**
 * The URL with one filter removed — for the "Cybersecurity ×" chips that
 * show what is currently narrowing the results.
 */
export function withoutFilter(
  current: ShopFilters,
  key: 'track' | 'level' | 'type' | 'q',
): string {
  return shopHref(current, { [key]: undefined });
}
