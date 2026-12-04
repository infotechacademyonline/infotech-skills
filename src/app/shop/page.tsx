/**
 * shop/page.tsx
 * The shop grid at /shop.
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
  catalog,
  Pagination,
  ProductCard,
  parseShopFilters,
  ShopFilterBar,
  TrackNotFoundError,
  withoutFilter,
} from '@/features/catalog';

export const metadata: Metadata = {
  /* Just "Shop". The layout's template appends " · Infotech Skills", so
     spelling the brand out here produced "Shop — Infotech Skills ·
     Infotech Skills" in the tab. */
  title: 'Shop',
  description:
    'Hands-on IT workbooks across cybersecurity, cloud, data, programming, networking and career skills.',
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

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
      <header className="flex flex-col gap-3 pb-8">
        <h1 className="text-fg text-3xl font-bold sm:text-4xl">
          {shop.activeTrack ? shop.activeTrack.name : 'All workbooks'}
        </h1>
        <p className="text-fg-muted max-w-2xl">
          Practical, printable workbooks that walk you through real IT tasks
          step by step.
        </p>
      </header>

      <ShopFilterBar filters={filters} tracks={shop.tracks} />

      <div className="flex items-baseline justify-between gap-4 pt-8 pb-4">
        <p className="text-fg-muted text-sm">
          {/* "1 workbook", not "1 workbooks". Small, and people notice. */}
          {shop.total} {shop.total === 1 ? 'workbook' : 'workbooks'}
          {shop.filters.q && (
            <>
              {' '}
              matching{' '}
              <span className="text-fg font-medium">“{shop.filters.q}”</span>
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
            A plain CSS grid: one column on a phone, two on a tablet, three
            on a laptop. `items-stretch` is implicit, which is why every
            card in a row is the height of the tallest one.
          */}
          <ul className="grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {shop.products.map((product) => (
              <li key={product.slug}>
                <ProductCard product={product} />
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
      <h2 className="text-fg text-lg font-semibold">
        No workbooks match those filters
      </h2>
      <p className="text-fg-muted max-w-md text-sm">
        Nothing here yet for this combination. Try removing one of them, or
        browse everything.
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        {filters.q && (
          <Link
            href={withoutFilter(filters, 'q')}
            className={buttonClasses('secondary', 'sm')}
          >
            Clear the search
          </Link>
        )}
        {filters.level && (
          <Link
            href={withoutFilter(filters, 'level')}
            className={buttonClasses('secondary', 'sm')}
          >
            Any level
          </Link>
        )}
        {filters.track && (
          <Link
            href={withoutFilter(filters, 'track')}
            className={buttonClasses('secondary', 'sm')}
          >
            All tracks
          </Link>
        )}
        <Link href="/shop" className={buttonClasses('primary', 'sm')}>
          Browse all workbooks
        </Link>
      </div>
    </Card>
  );
}
