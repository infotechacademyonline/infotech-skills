/**
 * shop/page.tsx
 * The shop at /shop: a navy header band, a sticky filter rail, a card grid.
 *
 * This is a SERVER component: it runs on the server, awaits the database
 * directly, and sends finished HTML. There is no loading spinner because
 * there is no client-side fetch — the page does not exist until the data
 * is in it. No `useEffect`, no `useState`, no fetch waterfall.
 *
 * Look at how little it does. It parses the URL, asks the service for a
 * page, and renders. Every rule about what is visible, how prices are
 * formatted and what "cheapest first" means lives behind catalog(). That is
 * the layering from step 1.4 paying for itself: this file cannot get those
 * wrong, because it cannot reach them.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Pagination,
  parseShopFilters,
  ShopFilterRail,
  ShopSearchForm,
  TrackNotFoundError,
  withoutFilter,
} from '@/features/catalog';
import { StorefrontFeaturedCard } from '@/features/catalog/components/storefront-featured-card';
import { catalog } from '@/features/catalog/server';

export const metadata: Metadata = {
  /* Just "Marketplace". The layout's template appends " · Infotech Skills", so
     spelling the brand out here produced "Marketplace — Infotech Skills ·
     Infotech Skills" in the tab. */
  title: 'Marketplace',
  description:
    'A curated marketplace for practical digital products: playbooks, courses, toolkits and bundles for your next move.',
};

/*
 * In this version of Next.js, params and searchParams are PROMISES, so they
 * must be awaited. They were plain objects until recently; the change lets
 * the framework start rendering the static parts of a page before the
 * request's specifics are known.
 */
export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parseShopFilters(await searchParams);

  let shop: Awaited<ReturnType<ReturnType<typeof catalog>['getShopPage']>>;
  try {
    shop = await catalog().getShopPage(filters);
  } catch (error) {
    /*
     * ?track=does-not-exist is a 404, not an empty grid. Showing "no
     * results" would tell the shopper their filter worked and matched
     * nothing — a different and untrue claim. notFound() renders the real
     * 404 page and sends the status code, so crawlers are told too.
     */
    if (error instanceof TrackNotFoundError) {
      notFound();
    }
    throw error;
  }

  const activeTrack = shop.activeTrack;

  return (
    <main>
      {/*
        The header band. Navy in both themes, like the home hero and the
        footer, so the three fixed-colour surfaces bracket the page. Every
        colour inside it therefore comes from the `on-navy` tokens, never
        --isk-fg, which flips to dark ink in light mode and would vanish.
      */}
      <section className="bg-navy-900 relative isolate overflow-hidden">
        {/* Two decorative layers behind the text: a cobalt wash to stop the
            navy reading as flat, and the faint grid. -z-10 puts them behind
            the content without taking it out of the flow. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(70%_110%_at_15%_0%,var(--isk-cobalt-700)_0%,transparent_60%)] opacity-70"
        />
        <div aria-hidden className="isk-grid-bg absolute inset-0 -z-10" />

        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-14 sm:px-6 lg:py-20">
          {/* A breadcrumb only when a track narrows the page, because only
              then is there a level above this one to climb back to. */}
          {activeTrack ? (
            <nav
              aria-label="Breadcrumb"
              className="isk-eyebrow text-on-navy-subtle"
            >
              <Link href="/shop" className="underline-offset-4 hover:underline">
                All products
              </Link>
              <span aria-hidden> / </span>
              <span>{activeTrack.name}</span>
            </nav>
          ) : (
            <p className="isk-eyebrow text-cobalt-300">Home / Shop</p>
          )}

          <h1 className="font-display text-on-navy max-w-3xl text-4xl font-extrabold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            {activeTrack ? activeTrack.name : 'All workbooks'}
          </h1>

          {/*
            Built from the track's name rather than read from a column,
            because `tracks` has no description column. Adding one is a
            migration plus editorial copy for all six tracks - real work,
            and not restyling work. Written so it reads correctly for any
            track name the editors add later, rather than a sentence that
            only makes sense for the six that exist today.
            TODO(abdulmatin): tracks.description + seed copy, phase 3.
          */}
          <p className="text-on-navy-muted max-w-2xl text-lg">
            {activeTrack
              ? `${activeTrack.name}: practical labs and workbooks for learning, building and shipping with confidence.`
              : `${shop.total} hands-on IT workbooks. Buy one to keep for good, or read them all with membership.`}
          </p>

          <ShopSearchForm filters={filters} className="mt-2" />
        </div>
      </section>

      {/*
        lg:grid-cols-[15rem_1fr] — a fixed rail and a flexible grid. The rail
        is a fixed width because filter labels have a natural length; giving
        it a fraction would make it stretch on a wide screen and leave the
        chips swimming in space.
      */}
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[15rem_1fr] lg:gap-14 lg:py-14">
        {/*
          `sticky top-24` keeps the filters beside the grid as you scroll a
          long page, instead of stranding them at the top. 24 is the header's
          height plus a little: a sticky element positioned at top-0 slides
          underneath a sticky header.

          `self-start` is the part people miss — a grid item stretches to the
          row's height by default, and a stretched element has nothing left
          to stick to, so position: sticky silently does nothing.
        */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <ShopFilterRail filters={filters} tracks={shop.tracks} />
        </aside>

        <div className="flex flex-col gap-6">
          <div className="border-border-default flex items-baseline justify-between gap-4 border-b pb-4">
            <p className="text-fg-muted text-sm">
              {/* "1 product", not "1 products". Small, and people notice. */}
              <span className="text-fg font-semibold">{shop.total}</span>{' '}
              {shop.total === 1 ? 'product' : 'products'}
              {shop.filters.q && (
                <>
                  {' '}
                  matching{' '}
                  <span className="text-fg font-medium">
                    “{shop.filters.q}”
                  </span>
                </>
              )}
            </p>
            {shop.isFiltered && (
              <Link
                href="/shop"
                className="text-accent text-sm underline-offset-4 hover:underline"
              >
                Clear filters
              </Link>
            )}
          </div>

          {shop.products.length === 0 ? (
            <EmptyState filters={filters} />
          ) : (
            <>
              {/*
                One column on a phone, two from `sm` up. Two rather than
                three even on a laptop, because the rail already took the
                width a third column needed and a 3:4 cover at a third of
                this column is a postage stamp.
              */}
              <ul className="grid list-none grid-cols-1 gap-x-3 gap-y-10 p-0 sm:grid-cols-2 xl:grid-cols-4">
                {!shop.isFiltered && (
                  <li>
                    <Link
                      href="/pricing"
                      className="bg-navy-900 text-on-navy group flex h-full min-h-72 flex-col justify-between rounded-2xl p-5"
                    >
                      <span className="bg-cobalt-300 text-navy-900 w-fit rounded-full px-2.5 py-1 text-[9px] font-bold tracking-[0.12em] uppercase">
                        Membership
                      </span>
                      <span>
                        <strong className="font-display block text-2xl leading-tight">
                          Read all {shop.total} workbooks
                        </strong>
                        <span className="text-on-navy-muted mt-2 block text-xs leading-5">
                          Online, on any device. Members save 30% when they want
                          to own one.
                        </span>
                      </span>
                      <span className="flex items-end justify-between gap-2">
                        <span className="font-display text-2xl font-extrabold">
                          $15
                          <span className="text-on-navy-muted text-xs font-normal">
                            /month
                          </span>
                        </span>
                        <span className="bg-bg-raised text-fg rounded-lg px-3 py-2 text-[11px] font-bold">
                          Become a member
                        </span>
                      </span>
                    </Link>
                  </li>
                )}
                {shop.products.map((product) => (
                  <li key={product.slug}>
                    <StorefrontFeaturedCard product={product} />
                  </li>
                ))}
              </ul>

              <Pagination
                filters={filters}
                page={shop.page}
                pageCount={shop.pageCount}
              />
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * The empty state.
 *
 * Blueprint section 17 asks every screen to handle five states, and this is
 * the one most often skipped. The rule it follows: say what happened, then
 * give a way out. A bare "No results" leaves the shopper stuck with filters
 * they may not remember setting, so each active filter is offered for
 * removal individually.
 */
function EmptyState({
  filters,
}: {
  filters: ReturnType<typeof parseShopFilters>;
}) {
  return (
    <Card className="flex flex-col items-center gap-4 px-6 py-16 text-center">
      <h2 className="font-display text-fg text-lg font-bold">
        Nothing matches those filters
      </h2>
      <p className="text-fg-muted max-w-md text-sm">
        Nothing here yet for this combination. Try removing one of them, or
        browse everything.
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        {filters.q && (
          <Link
            href={withoutFilter(filters, 'q')}
            className={buttonClasses('secondary', 'sm', undefined, 'pill')}
          >
            Clear the search
          </Link>
        )}
        {filters.level && (
          <Link
            href={withoutFilter(filters, 'level')}
            className={buttonClasses('secondary', 'sm', undefined, 'pill')}
          >
            Any level
          </Link>
        )}
        {filters.type && (
          <Link
            href={withoutFilter(filters, 'type')}
            className={buttonClasses('secondary', 'sm', undefined, 'pill')}
          >
            Any format
          </Link>
        )}
        {filters.track && (
          <Link
            href={withoutFilter(filters, 'track')}
            className={buttonClasses('secondary', 'sm', undefined, 'pill')}
          >
            All tracks
          </Link>
        )}
        <Link
          href="/shop"
          className={buttonClasses('primary', 'sm', undefined, 'pill')}
        >
          Browse everything
        </Link>
      </div>
    </Card>
  );
}
