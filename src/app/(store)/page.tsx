/**
 * (store)/page.tsx
 * The home page.
 *
 * Blueprint section 11 describes the full landing page. What is here is
 * the part that can be built honestly today: an animated hero, the track
 * grid, how it works, real featured workbooks and a closing call to
 * action.
 *
 * Reviews, the FAQ and the newsletter are left out rather than faked.
 * They need customers, answers the business has agreed, and a mailing
 * list that exists. A section of invented five-star reviews is not a
 * placeholder; it is a claim that ships.
 */

import { cn } from 'cn';
import {
  ArrowRight,
  BookOpen,
  Download,
  FileCheck2,
  Sparkles,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { HeroNetwork } from '@/components/visual/hero-network';
import { ProductCard, shopFiltersSchema, TrackChip } from '@/features/catalog';
import { catalog } from '@/features/catalog/server';

export const metadata: Metadata = {
  /* No `title`: the layout's default already reads "Infotech Skills —
     Hands-on IT workbooks", and the template would say the brand twice. */
  description:
    'Hands-on IT workbooks that get you job-ready. Cybersecurity, cloud, data, AI and career labs you work through step by step.',
};

const HOW_IT_WORKS = [
  {
    step: 'Pick',
    Icon: BookOpen,
    body: 'Choose a workbook from the track you want to grow in. Every one is a real task, not a quiz.',
  },
  {
    step: 'Practise',
    Icon: Download,
    body: 'Work through it at your own pace, on screen or printed. You fill in the findings yourself.',
  },
  {
    step: 'Prove',
    Icon: FileCheck2,
    body: 'Finish with something you can show: an investigation write-up, a dashboard, a portfolio piece.',
  },
] as const;

/*
 * The home page shows live catalogue data, so it is NOT frozen into the
 * build either. See the long note in workbooks/[slug]/page.tsx: the
 * catalogue changes when an editor publishes, not when we deploy, and a
 * page prerendered at build time cannot know that.
 *
 * `force-dynamic` rather than the `revalidate` used there, because this
 * route has no dynamic segment: ISR needs a first request to cache
 * AGAINST, and a single fixed path would simply be prerendered at build
 * time regardless, which is the thing being avoided. Every visit therefore
 * costs one query - small, local, and on the list to be cached in
 * blueprint section 15.
 */
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  /*
   * One call, not two. getShopPage already returns the tracks alongside
   * the products, because the shop's filter bar needs them - so the home
   * page gets its track grid for free rather than issuing its own query.
   */
  const featured = await catalog().getShopPage(
    shopFiltersSchema.parse({ perPage: 6 }),
  );

  return (
    <main className="flex flex-col">
      {/* ============================ Hero ============================ */}
      <section className="bg-navy-900 relative isolate overflow-hidden">
        {/* Three stacked decorative layers, all behind the content and all
            inert: a colour wash, the 1px grid, then the live canvas. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10"
          style={{ background: 'var(--isk-gradient-hero)' }}
        />
        <div
          aria-hidden="true"
          className="isk-grid-bg absolute inset-0 -z-10 opacity-60"
        />
        <HeroNetwork className="isk-fade-edges absolute inset-0 -z-10 h-full w-full" />

        <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-20 sm:px-6 lg:py-32">
          <div className="flex max-w-3xl flex-col gap-6">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 backdrop-blur">
              <Sparkles
                className="text-cobalt-300 size-3.5"
                aria-hidden="true"
              />
              <span className="isk-eyebrow text-on-navy-muted">
                From Infotech Academy
              </span>
            </span>

            {/*
              `text-on-navy`, not `text-fg`. This section is navy in BOTH
              themes, but --isk-fg flips to dark ink in light mode, so the
              headline would have been near-invisible for half of all
              visitors. Fixed backgrounds need fixed foregrounds.
            */}
            <h1 className="isk-display text-on-navy">
              Hands-on IT workbooks that get you{' '}
              <span className="text-cobalt-300">job-ready</span>
            </h1>

            <p className="text-lead text-on-navy-muted max-w-2xl">
              Stop watching tutorials you forget. Work through real
              investigations, deployments and dashboards — and finish with proof
              you can show an employer.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/shop"
                className={buttonClasses('primary', 'lg', undefined, 'pill')}
              >
                Browse workbooks
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                href="/workbooks/certready"
                className={buttonClasses('onNavy', 'lg', undefined, 'pill')}
              >
                Get the free CertReady
              </Link>
            </div>
          </div>

          {/* Three facts, pulled from the database rather than asserted. */}
          <dl className="flex flex-wrap gap-x-10 gap-y-4 border-t border-white/10 pt-8">
            {[
              { label: 'Workbooks', value: String(featured.total) },
              { label: 'Tracks', value: String(featured.tracks.length) },
              { label: 'Free to start', value: '1' },
            ].map((stat) => (
              <div key={stat.label} className="flex flex-col gap-1">
                <dt className="isk-eyebrow text-on-navy-subtle">
                  {stat.label}
                </dt>
                <dd className="font-display text-on-navy text-3xl font-extrabold">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* =========================== Tracks =========================== */}
      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-col gap-3 pb-10">
          <span className="isk-eyebrow text-accent">Choose your path</span>
          <h2 className="text-h2 text-fg font-extrabold">Pick a track</h2>
          <p className="text-lead text-fg-muted max-w-xl">
            Six paths through the work. Start wherever you are.
          </p>
        </div>

        <ul className="grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {featured.tracks.map((track) => (
            <li key={track.id}>
              <Link
                href={`/shop?track=${track.slug}`}
                className={cn(
                  'group relative flex h-full flex-col gap-4 overflow-hidden rounded-lg p-6',
                  'border-border-default bg-bg-raised border shadow-sm',
                  'hover:border-border-strong transition-all duration-300 hover:-translate-y-1 hover:shadow-md',
                )}
              >
                {/* A wash in the track's own colour, revealed on hover.
                    color-mix keeps it derived from the one token. */}
                <span
                  aria-hidden="true"
                  className="absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                  style={{
                    background: `linear-gradient(135deg, color-mix(in srgb, var(--isk-${track.colourToken}) 10%, transparent), transparent 60%)`,
                  }}
                />
                <TrackChip name={track.name} colourToken={track.colourToken} />
                <span className="font-display text-fg text-lg font-bold">
                  {track.name}
                </span>
                <span className="text-accent mt-auto inline-flex items-center gap-1.5 text-sm font-medium">
                  Browse workbooks
                  <ArrowRight
                    className="size-4 transition-transform duration-300 group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ======================== How it works ======================== */}
      <section className="border-border-default bg-bg-sunken border-y">
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-3 pb-10">
            <span className="isk-eyebrow text-warm">How it works</span>
            <h2 className="text-h2 text-fg font-extrabold">
              Pick. Practise. Prove.
            </h2>
          </div>

          <ol className="grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-3">
            {HOW_IT_WORKS.map((item, index) => (
              <li
                key={item.step}
                className="border-border-default bg-bg-raised flex flex-col gap-4 rounded-lg border p-6 shadow-sm"
              >
                <span className="bg-accent-subtle text-accent grid size-11 place-items-center rounded-md">
                  <item.Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-display text-warm text-4xl font-extrabold">
                  0{index + 1}
                </span>
                <h3 className="text-h3 text-fg font-bold">{item.step}</h3>
                <p className="text-fg-muted text-sm">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ========================== Featured ========================== */}
      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6 pb-10">
          <div className="flex flex-col gap-3">
            <span className="isk-eyebrow text-accent">The catalogue</span>
            <h2 className="text-h2 text-fg font-extrabold">
              Popular workbooks
            </h2>
            {/* A count, not a curated list: there is no sales data yet, so
                "popular" is still the order the editors chose. */}
            <p className="text-lead text-fg-muted">
              {featured.total} workbooks, across {featured.tracks.length}{' '}
              tracks.
            </p>
          </div>
          <Link
            href="/shop"
            className={buttonClasses('secondary', 'default', undefined, 'pill')}
          >
            See all {featured.total}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <ul className="grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {featured.products.map((product) => (
            <li key={product.slug}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      </section>

      {/* ======================== Closing CTA ========================= */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6">
        <div className="isk-grid-bg bg-navy-900 relative isolate overflow-hidden rounded-xl border border-white/10 px-6 py-16 text-center sm:px-12">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10"
            style={{ background: 'var(--isk-gradient-hero)' }}
          />
          <h2 className="text-h2 text-on-navy font-extrabold">
            Start with the free one
          </h2>
          <p className="text-lead text-on-navy-muted mx-auto max-w-xl pt-4">
            CertReady walks you through choosing a certification and building a
            study plan. No card, no account trial — it is simply free.
          </p>
          <div className="flex justify-center pt-8">
            <Link
              href="/workbooks/certready"
              className={buttonClasses('primary', 'lg', undefined, 'pill')}
            >
              Get CertReady free
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
