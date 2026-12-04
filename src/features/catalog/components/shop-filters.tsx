/**
 * shop-filters.tsx
 * The track rail, level list, sort control and search box above the grid.
 * Called by: the /shop page.
 *
 * Every control here is an <a> or a <form>, so the whole thing is a server
 * component and ships zero JavaScript. The search box is a GET form: the
 * browser turns it into `?q=...` by itself, which is a feature browsers
 * have had since 1995 and that React apps routinely reimplement badly.
 *
 * `aria-current="page"` marks the active filter. Sighted users see it from
 * the colour; without this, a screen-reader user hears a list of links with
 * no indication which one is in force.
 */
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { PRODUCT_LEVELS, type ShopFilters } from '../schemas';
import type { TrackSummary } from '../server/catalog.service';
import { shopHref } from '../url';
import { LEVEL_LABELS } from './product-card';
import { TrackChip } from './track-chip';

const SORT_LABELS: Record<ShopFilters['sort'], string> = {
  popular: 'Most popular',
  newest: 'Newest',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
};

function FilterLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'rounded-full border px-3 py-1.5 text-sm transition-colors duration-200',
        active
          ? 'border-accent bg-accent text-fg-on-accent'
          : 'border-border-default bg-bg-raised text-fg-muted hover:border-border-strong hover:text-fg',
      )}
    >
      {children}
    </Link>
  );
}

export function ShopFilterBar({
  filters,
  tracks,
}: {
  filters: ShopFilters;
  tracks: TrackSummary[];
}) {
  return (
    <div className="flex flex-col gap-6">
      {/*
        A GET form. No onSubmit, no state, no client component: pressing
        Enter navigates to /shop?q=... and the server renders the result.
        The hidden inputs carry the other filters along, or searching would
        silently drop the track the shopper had chosen.
      */}
      <form action="/shop" method="get" className="flex gap-2">
        <label htmlFor="shop-search" className="sr-only-isk">
          Search workbooks
        </label>
        <input
          id="shop-search"
          type="search"
          name="q"
          defaultValue={filters.q ?? ''}
          placeholder="Search workbooks…"
          className={cn(
            'border-border-default bg-bg-raised h-11 w-full max-w-md rounded-md border px-4',
            'text-fg placeholder:text-fg-subtle text-sm',
            'hover:border-border-strong transition-colors duration-200',
          )}
        />
        {filters.track && (
          <input type="hidden" name="track" value={filters.track} />
        )}
        {filters.level && (
          <input type="hidden" name="level" value={filters.level} />
        )}
        {filters.sort !== 'popular' && (
          <input type="hidden" name="sort" value={filters.sort} />
        )}
        <button
          type="submit"
          className="bg-accent text-fg-on-accent hover:bg-accent-hover h-11 shrink-0 rounded-md px-5 text-sm font-medium transition-colors duration-200"
        >
          Search
        </button>
      </form>

      <nav aria-label="Filter by track" className="flex flex-col gap-2">
        <h2 className="text-fg-subtle text-xs font-semibold tracking-wide uppercase">
          Track
        </h2>
        <div className="flex flex-wrap gap-2">
          <FilterLink
            href={shopHref(filters, { track: undefined })}
            active={!filters.track}
          >
            All tracks
          </FilterLink>
          {tracks.map((track) => {
            const active = filters.track === track.slug;
            return (
              <Link
                key={track.id}
                href={shopHref(filters, {
                  track: active ? undefined : track.slug,
                })}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-full transition-opacity duration-200',
                  active
                    ? 'ring-offset-bg ring-2 ring-offset-2'
                    : 'opacity-80 hover:opacity-100',
                )}
                style={
                  active
                    ? ({
                        '--tw-ring-color': `var(--isk-${track.colourToken})`,
                      } as React.CSSProperties)
                    : undefined
                }
              >
                <TrackChip
                  name={track.name}
                  colourToken={track.colourToken}
                  className="px-3 py-1.5 text-sm"
                />
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="flex flex-wrap gap-x-8 gap-y-4">
        <nav aria-label="Filter by level" className="flex flex-col gap-2">
          <h2 className="text-fg-subtle text-xs font-semibold tracking-wide uppercase">
            Level
          </h2>
          <div className="flex flex-wrap gap-2">
            <FilterLink
              href={shopHref(filters, { level: undefined })}
              active={!filters.level}
            >
              Any level
            </FilterLink>
            {PRODUCT_LEVELS.map((level) => {
              const active = filters.level === level;
              return (
                <FilterLink
                  key={level}
                  href={shopHref(filters, {
                    level: active ? undefined : level,
                  })}
                  active={active}
                >
                  {LEVEL_LABELS[level]}
                </FilterLink>
              );
            })}
          </div>
        </nav>

        <nav aria-label="Sort" className="flex flex-col gap-2">
          <h2 className="text-fg-subtle text-xs font-semibold tracking-wide uppercase">
            Sort
          </h2>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(SORT_LABELS) as ShopFilters['sort'][]).map((sort) => (
              <FilterLink
                key={sort}
                href={shopHref(filters, { sort })}
                active={filters.sort === sort}
              >
                {SORT_LABELS[sort]}
              </FilterLink>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
