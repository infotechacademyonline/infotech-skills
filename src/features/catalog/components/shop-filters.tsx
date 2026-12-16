/**
 * shop-filters.tsx
 * The search box, track rail, level list and sort control for /shop.
 * Called by: the /shop page.
 *
 * Two exports, not one
 * --------------------
 * Originally this file exported a single <ShopFilterBar> that sat in a
 * horizontal strip above the grid. The redesign puts the search box in the
 * page's navy header band and the filters in a sticky sidebar, which are
 * two different places in the layout. A component cannot render itself in
 * two places, so it became two components.
 *
 * That is the usual reason to split a component: not size, but that the
 * pieces now have different parents. Splitting by line count instead gives
 * you small components that still have to be used together.
 *
 * Every control here is an <a> or a <form>, so both are server components
 * and ship ZERO JavaScript. The search box is a GET form: the browser turns
 * it into `?q=...` by itself, a feature browsers have had since 1995 and
 * that React apps routinely reimplement badly - usually with a `useState`,
 * a `useEffect` and a lost first keystroke.
 *
 * `aria-current="page"` marks the active filter. Sighted users see it from
 * the colour; without this, a screen-reader user hears a list of links with
 * no indication which one is in force.
 */

import { cn } from 'cn';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { PRODUCT_TYPES } from '../constants';
import { LEVEL_LABELS, PRODUCT_TYPE_LABELS } from '../labels';
import { PRODUCT_LEVELS, type ShopFilters } from '../schemas';
import type { TrackSummary } from '../server/catalog.service';
import { shopHref } from '../url';
import { TrackChip } from './track-chip';

const SORT_LABELS: Record<ShopFilters['sort'], string> = {
  popular: 'Most popular',
  newest: 'Newest',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
};

/**
 * The hidden inputs that carry the OTHER filters through a search.
 *
 * Without these, typing in the search box silently drops the track and
 * level the shopper had chosen, because a GET form submits only the fields
 * it contains. The shopper sees their filters reset themselves and has no
 * idea why.
 */
function CarriedFilters({ filters }: { filters: ShopFilters }) {
  return (
    <>
      {filters.track && (
        <input type="hidden" name="track" value={filters.track} />
      )}
      {filters.level && (
        <input type="hidden" name="level" value={filters.level} />
      )}
      {filters.type && <input type="hidden" name="type" value={filters.type} />}
      {filters.sort !== 'popular' && (
        <input type="hidden" name="sort" value={filters.sort} />
      )}
    </>
  );
}

/** The search box. Lives in the page's header band. */
export function ShopSearchForm({
  filters,
  className,
}: {
  filters: ShopFilters;
  className?: string;
}) {
  return (
    <form
      action="/shop"
      method="get"
      /*
       * `group` lets the children react to focus ANYWHERE inside this form
       * (`group-focus-within:`), so the whole pill lights up when the input
       * is focused rather than just the input's own border. One visible
       * focus target instead of two competing ones.
       */
      className={cn(
        'group flex w-full max-w-xl items-center gap-2 rounded-full',
        'border border-white/15 bg-white/10 p-1.5 pl-5 backdrop-blur-sm',
        'transition-colors duration-200',
        'focus-within:border-cobalt-300 focus-within:bg-white/15',
        className,
      )}
    >
      <Search className="text-on-navy-subtle size-4 shrink-0" aria-hidden />
      <label htmlFor="shop-search" className="sr-only-isk">
        Search the catalogue
      </label>
      <input
        id="shop-search"
        type="search"
        name="q"
        defaultValue={filters.q ?? ''}
        placeholder="Search the catalogue…"
        /*
         * `bg-transparent` and `outline-none` on the input itself: the pill
         * around it is the control now, so an inner box would draw a
         * rectangle inside a rounded shape.
         */
        className="text-on-navy placeholder:text-on-navy-subtle h-10 w-full min-w-0 bg-transparent text-sm outline-none"
      />
      <CarriedFilters filters={filters} />
      <button
        type="submit"
        className="text-navy-900 hover:bg-cobalt-300 h-10 shrink-0 rounded-full bg-white px-5 text-sm font-semibold transition-colors duration-200"
      >
        Search
      </button>
    </form>
  );
}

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

/** One labelled block in the rail. */
function FilterGroup({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="isk-eyebrow text-fg-subtle">{label}</h2>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/** The track / level / sort filters. Lives in the sticky sidebar. */
export function ShopFilterRail({
  filters,
  tracks,
}: {
  filters: ShopFilters;
  tracks: TrackSummary[];
}) {
  return (
    /*
     * One <nav> wrapping all three groups, each with its own heading, so a
     * screen reader lists "Filters" once and the headings give its
     * structure. Three sibling <nav>s would be three landmarks for one
     * sidebar.
     */
    <nav aria-label="Filters" className="flex flex-col gap-7">
      <FilterGroup label="Track">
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
              /*
               * The ring takes the track's OWN colour, so the selected chip
               * is outlined in the hue it already carries. Set through a
               * CSS variable because the value is data, not a class name -
               * Tailwind cannot generate a class per database row.
               */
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
      </FilterGroup>

      <FilterGroup label="Level">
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
              href={shopHref(filters, { level: active ? undefined : level })}
              active={active}
            >
              {LEVEL_LABELS[level]}
            </FilterLink>
          );
        })}
      </FilterGroup>

      <FilterGroup label="Format">
        <FilterLink
          href={shopHref(filters, { type: undefined })}
          active={!filters.type}
        >
          Any format
        </FilterLink>
        {PRODUCT_TYPES.map((type) => {
          const active = filters.type === type;
          return (
            <FilterLink
              key={type}
              href={shopHref(filters, { type: active ? undefined : type })}
              active={active}
            >
              {PRODUCT_TYPE_LABELS[type]}
            </FilterLink>
          );
        })}
      </FilterGroup>

      <FilterGroup label="Sort">
        {(Object.keys(SORT_LABELS) as ShopFilters['sort'][]).map((sort) => (
          <FilterLink
            key={sort}
            href={shopHref(filters, { sort })}
            active={filters.sort === sort}
          >
            {SORT_LABELS[sort]}
          </FilterLink>
        ))}
      </FilterGroup>
    </nav>
  );
}
