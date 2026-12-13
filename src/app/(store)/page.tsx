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

import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  FileCheck2,
  Sparkles,
} from 'lucide-react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { HeroNetwork } from '@/components/visual/hero-network';
import { TrackGallery } from '@/components/visual/track-gallery';
import { ProductCard, shopFiltersSchema } from '@/features/catalog';
import { catalog } from '@/features/catalog/server';
import { PHOTOS, photoUrl } from '@/lib/photography';

export const metadata: Metadata = {
  /* No `title`: the layout's default already reads "Infotech Skills —
     Hands-on IT training you own", and the template would say the brand
     twice. */
  description:
    'Hands-on IT training that gets you job-ready. Cybersecurity, cloud, data, AI and career skills you work through step by step.',
};

const HOW_IT_WORKS = [
  {
    step: 'Pick',
    Icon: BookOpen,
    body: 'Choose something from the track you want to grow in. Every one is a real task, not a quiz.',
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
        {/*
          A real photograph, sitting ABOVE the colour wash rather than
          behind it: that wash ends in an opaque linear-gradient, so an
          image underneath it would never be seen at all.

          Then a scrim over the photograph. Without one, the headline's
          contrast depends on whichever part of the picture happens to
          sit behind a given letter, which is not something you can
          test once and rely on.
        */}
        <Image
          src={photoUrl(PHOTOS.hero, 2000)}
          alt={PHOTOS.hero.alt}
          fill
          priority
          sizes="100vw"
          className="absolute inset-0 -z-10 object-cover opacity-40"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10"
          style={{
            background:
              'linear-gradient(180deg, rgba(10,24,56,0.82) 0%, rgba(10,24,56,0.92) 100%)',
          }}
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
              Hands-on IT training that gets you{' '}
              <span className="text-cobalt-300">job-ready</span>
            </h1>

            <p className="text-lead text-on-navy-muted max-w-2xl">
              Work through real investigations, deployments and dashboards at
              your own pace — and finish with proof you can show an employer.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/shop"
                className={buttonClasses('primary', 'lg', undefined, 'pill')}
              >
                Browse the catalogue
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                href="/products/certready"
                className={buttonClasses('onNavy', 'lg', undefined, 'pill')}
              >
                Get the free CertReady
              </Link>
            </div>
          </div>

          {/* Three facts, pulled from the database rather than asserted. */}
          <dl className="flex flex-wrap gap-x-10 gap-y-4 border-t border-white/10 pt-8">
            {[
              { label: 'Products', value: String(featured.total) },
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

        {/* The six scenes are built in track-gallery.tsx, which keeps
            three.js out of the first paint. See the long note there. */}
        <TrackGallery tracks={[...featured.tracks]} />
      </section>

      {/* ===================== What you actually get ===================== */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          {/*
            The picture is not decoration here. People hesitate before
            buying because they cannot tell what the thing physically IS -
            something to skim, something to watch, or something they will
            actually write in. One photograph answers that faster than the
            paragraph beside it.

            It is keyed to the catalogue as it stands, which is workbooks.
            When a second format ships this picture has to stop being the
            only one, or the page will quietly misdescribe half the shop.
          */}
          <div className="border-border-default relative aspect-4/3 overflow-hidden rounded-xl border">
            <Image
              src={photoUrl(PHOTOS.workbook, 1200)}
              alt={PHOTOS.workbook.alt}
              fill
              sizes="(min-width: 1024px) 36rem, 100vw"
              className="object-cover"
            />
          </div>

          <div className="flex flex-col gap-5">
            <span className="isk-eyebrow text-fg-subtle">
              What you actually get
            </span>
            <h2 className="text-h2 text-fg font-extrabold">
              Something you work through, and then own
            </h2>
            <p className="text-lead text-fg-muted">
              Today that means workbooks: printable PDFs built around one real
              task. You read it on screen or print it, write your own findings
              in it, and keep it afterwards — it stays in your library for good,
              and you can download it again whenever you need to.
            </p>
            <ul className="text-fg-muted flex flex-col gap-2 text-sm">
              {[
                'Real investigations, deployments and dashboards',
                'Yours to keep, re-download and print',
                'A free one to start, so you can judge before paying',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <Check
                    className="text-accent mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ======================== How it works ======================== */}
      <section className="border-border-default bg-bg-sunken border-y">
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-3 pb-10">
            <span className="isk-eyebrow text-fg-subtle">How it works</span>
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
                <span className="font-display text-fg text-4xl font-extrabold">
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
              Popular right now
            </h2>
            {/* A count, not a curated list: there is no sales data yet, so
                "popular" is still the order the editors chose. */}
            <p className="text-lead text-fg-muted">
              {featured.total} products, across {featured.tracks.length} tracks.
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
              href="/products/certready"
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
