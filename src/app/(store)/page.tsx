/**
 * (store)/page.tsx
 * The home page.
 *
 * Blueprint section 11 describes a long landing page: animated network
 * canvas, floating 3D covers, a scroll-drawn learning path, reviews, FAQ,
 * newsletter. What is here is the part that can be built honestly today:
 * the hero, the tracks, how it works, and real featured workbooks from the
 * database.
 *
 * The rest is left out on purpose rather than faked. Reviews need
 * customers; the FAQ needs answers the business has agreed; the newsletter
 * needs a mailing list that exists. A section of invented five-star
 * reviews is not a placeholder, it is a lie that ships.
 *
 * The 3D hero is also deferred deliberately — blueprint section 16 budgets
 * it as a lazy-loaded chunk "only on capable devices", which is a
 * performance decision worth making properly rather than bolting on.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  catalog,
  ProductCard,
  shopFiltersSchema,
  TrackChip,
} from '@/features/catalog';

export const metadata: Metadata = {
  /* No `title` here: the layout's `default` already reads
     "Infotech Skills — Hands-on IT workbooks", and the template would
     otherwise make the home page say the brand twice. */
  description:
    'Hands-on IT workbooks that get you job-ready. Cybersecurity, cloud, data, AI and career labs you work through step by step.',
};

const HOW_IT_WORKS = [
  {
    step: 'Pick',
    body: 'Choose a workbook from the track you want to grow in. Every one is a real task, not a quiz.',
  },
  {
    step: 'Practise',
    body: 'Work through it at your own pace, on screen or printed. You fill in the findings yourself.',
  },
  {
    step: 'Prove',
    body: 'Finish with something you can show: an investigation write-up, a dashboard, a portfolio piece.',
  },
] as const;

export default async function HomePage() {
  /*
   * One call, not two. getShopPage already returns the tracks alongside
   * the products, because the shop's filter bar needs them — so the home
   * page gets its track tiles for free rather than issuing its own query.
   */
  const featured = await catalog().getShopPage(
    shopFiltersSchema.parse({ perPage: 6 }),
  );

  return (
    <main className="flex flex-col">
      {/* ---------------- Hero ---------------- */}
      <section className="border-border-default bg-navy-950 border-b text-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-16 sm:px-6 lg:py-24">
          <div className="flex max-w-3xl flex-col gap-5">
            <p className="text-sm font-medium text-sky-300">
              From Infotech Academy
            </p>
            {/*
              The headline is an h1 and there is exactly one per page.
              Heading levels are how a screen-reader user skims; using an
              h1 for styling, or three of them, turns the outline to noise.
            */}
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
              Hands-on IT workbooks that get you job-ready
            </h1>
            {/*
              white/75, NOT text-fg-muted. This section is navy in BOTH
              colour schemes, but --isk-fg-muted flips to dark slate in
              light mode, which would have been near-invisible here. A
              fixed background needs fixed foreground colours; semantic
              tokens only track the page's own background.
            */}
            <p className="max-w-2xl text-lg text-white/75 sm:text-xl">
              Stop watching tutorials you forget. Work through real
              investigations, deployments and dashboards — and finish with proof
              you can show an employer.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link href="/shop" className={buttonClasses('primary', 'lg')}>
              Browse workbooks
            </Link>
            <Link
              href="/workbooks/certready"
              className={buttonClasses('secondary', 'lg')}
            >
              Get the free CertReady
            </Link>
          </div>
        </div>
      </section>

      {/* ---------------- Tracks ---------------- */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <div className="flex flex-col gap-2 pb-6">
          <h2 className="text-fg text-2xl font-bold sm:text-3xl">
            Pick a track
          </h2>
          <p className="text-fg-muted">Six paths. Start wherever you are.</p>
        </div>

        <ul className="grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {featured.tracks.map((track) => (
            <li key={track.id}>
              <Link href={`/shop?track=${track.slug}`} className="block h-full">
                <Card interactive className="flex h-full flex-col gap-3 p-5">
                  <TrackChip
                    name={track.name}
                    colourToken={track.colourToken}
                  />
                  <p className="text-fg-muted text-sm">
                    Browse the {track.name} workbooks →
                  </p>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------------- How it works ---------------- */}
      <section className="border-border-default bg-bg-sunken border-y">
        <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-fg pb-6 text-2xl font-bold sm:text-3xl">
            How it works
          </h2>
          <ol className="grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-3">
            {HOW_IT_WORKS.map((item, index) => (
              <li key={item.step} className="flex flex-col gap-2">
                <span className="text-accent font-mono text-sm">
                  0{index + 1}
                </span>
                <h3 className="text-fg text-lg font-semibold">{item.step}</h3>
                <p className="text-fg-muted text-sm">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------- Featured ---------------- */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-fg text-2xl font-bold sm:text-3xl">
              Popular workbooks
            </h2>
            {/* A count, not a curated list: there is no sales data yet,
                so "popular" is still the order the editors chose. */}
            <p className="text-fg-muted">
              {featured.total} workbooks in the catalogue.
            </p>
          </div>
          <Link href="/shop" className={buttonClasses('secondary', 'sm')}>
            See all {featured.total}
          </Link>
        </div>

        <ul className="grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {featured.products.map((product) => (
            <li key={product.slug}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
