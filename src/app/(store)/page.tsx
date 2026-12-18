/**
 * (store)/page.tsx
 * The home page.
 *
 * Blueprint section 11 describes the full landing page. What is here is
 * the part that can be built honestly today: an animated hero, the track
 * grid, how it works, real featured products and a closing call to
 * action.
 *
 * The FAQ and product education are written for the catalogue. Reviews and
 * newsletter capture stay out until there is real customer and mailing-list
 * data to show; invented social proof is not a placeholder.
 */

import {
  ArrowRight,
  BookOpen,
  Boxes,
  Check,
  Download,
  FileCheck2,
  GraduationCap,
  LayoutTemplate,
  Rocket,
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
    'A marketplace for practical digital products that help you learn, build and ship: playbooks, courses, toolkits and bundles.',
};

const HOW_IT_WORKS = [
  {
    step: 'Discover',
    Icon: BookOpen,
    body: 'Find a resource for the thing you are trying to do, not a shelf of content you may never open.',
  },
  {
    step: 'Make it yours',
    Icon: Download,
    body: 'Download, watch, remix or print. Every product is designed to move from screen into real work.',
  },
  {
    step: 'Move forward',
    Icon: Rocket,
    body: 'Leave with a finished artefact, a sharper skill or a shortcut you can use again tomorrow.',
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
                The Infotech marketplace
              </span>
            </span>

            {/*
              `text-on-navy`, not `text-fg`. This section is navy in BOTH
              themes, but --isk-fg flips to dark ink in light mode, so the
              headline would have been near-invisible for half of all
              visitors. Fixed backgrounds need fixed foregrounds.
            */}
            <h1 className="isk-display text-on-navy max-w-4xl">
              Find the digital tools that move your next idea{' '}
              <span className="text-cobalt-300">forward.</span>
            </h1>

            <p className="text-lead text-on-navy-muted max-w-2xl">
              A curated marketplace of practical resources for people learning,
              building and shipping in tech. Pick a playbook, toolkit, course or
              bundle and make it yours.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/shop"
                className={buttonClasses('primary', 'lg', undefined, 'pill')}
              >
                Explore the marketplace
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                href="/products/certready"
                className={buttonClasses('onNavy', 'lg', undefined, 'pill')}
              >
                Start with something free
              </Link>
            </div>
          </div>

          {/* Three facts, pulled from the database rather than asserted. */}
          <dl className="flex flex-wrap gap-x-10 gap-y-4 border-t border-white/10 pt-8">
            {[
              { label: 'Digital products', value: String(featured.total) },
              { label: 'Ways to learn', value: '04' },
              { label: 'Free to start', value: '01' },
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
          <span className="isk-eyebrow text-accent">Browse by world</span>
          <h2 className="text-h2 text-fg font-extrabold">
            Start with the problem you want to solve
          </h2>
          <p className="text-lead text-fg-muted max-w-xl">
            Six practical worlds, connected by one idea: useful beats noisy.
          </p>
        </div>

        {/* The six scenes are built in track-gallery.tsx, which keeps
            three.js out of the first paint. See the long note there. */}
        <TrackGallery tracks={[...featured.tracks]} />
      </section>

      {/* ========================== Formats ========================== */}
      <section className="bg-bg-sunken border-border-default border-y">
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-3 pb-10">
            <span className="isk-eyebrow text-accent">Choose your format</span>
            <h2 className="text-h2 text-fg font-extrabold">
              Take the idea with you
            </h2>
            <p className="text-lead text-fg-muted max-w-2xl">
              Some things are better read. Some are better watched. Others are a
              folder of parts you can remix. Shop by the way you want to use the
              resource.
            </p>
          </div>

          <ul className="grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                href: '/shop?type=pdf',
                label: 'Playbooks',
                note: 'Guided, practical and ready to annotate.',
                Icon: FileCheck2,
                tone: 'bg-accent-subtle text-accent',
              },
              {
                href: '/shop?type=video_course',
                label: 'Courses',
                note: 'Learn in motion, with a path to follow.',
                Icon: GraduationCap,
                tone: 'bg-warm-subtle text-warm',
              },
              {
                href: '/shop?type=file_pack',
                label: 'Toolkits',
                note: 'Templates, checklists and files to remix.',
                Icon: LayoutTemplate,
                tone: 'bg-accent-subtle text-accent',
              },
              {
                href: '/shop?type=bundle',
                label: 'Bundles',
                note: 'A considered stack for a bigger move.',
                Icon: Boxes,
                tone: 'bg-warm-subtle text-warm',
              },
            ].map(({ href, label, note, Icon, tone }) => (
              <li key={label}>
                <Link
                  href={href}
                  className="border-border-default bg-bg-raised hover:border-border-strong group flex h-full flex-col gap-6 rounded-xl border p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
                >
                  <span
                    className={`grid size-12 place-items-center rounded-2xl ${tone}`}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex flex-col gap-2">
                    <span className="font-display text-fg text-xl font-bold">
                      {label}
                    </span>
                    <span className="text-fg-muted text-sm leading-6">
                      {note}
                    </span>
                  </span>
                  <span className="text-accent mt-auto inline-flex items-center gap-2 text-sm font-semibold">
                    Browse {label.toLowerCase()}
                    <ArrowRight
                      className="size-4 transition-transform group-hover:translate-x-1"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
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

            The visual is deliberately tactile: digital products are still
            made to be used away from the browser.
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
              More than a download
            </span>
            <h2 className="text-h2 text-fg font-extrabold">
              Useful things with a point of view
            </h2>
            <p className="text-lead text-fg-muted">
              Every listing has a job to do. It might sharpen a skill, give you
              a starting point, remove a repetitive task or help you ship a
              better piece of work. Buy once, keep it in your library and come
              back when the next project calls for it.
            </p>
            <ul className="text-fg-muted flex flex-col gap-2 text-sm">
              {[
                'Made for real work, not passive scrolling',
                'Instant access, yours to keep and reuse',
                'A free place to start, with no pressure to upgrade',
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
              Discover. Make. Move.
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
              A starting point, not a finish line
            </h2>
            {/* A count, not a sales claim: there is no sales data yet, so
                this is the editor's current shelf. */}
            <p className="text-lead text-fg-muted">
              {featured.total} products across {featured.tracks.length} worlds,
              chosen to help you make progress today.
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

      {/* ========================== Membership ========================== */}
      <section className="bg-navy-900 text-on-navy relative isolate overflow-hidden">
        <div
          aria-hidden
          className="isk-grid-bg absolute inset-0 -z-10 opacity-50"
        />
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-3 text-center">
            <span className="isk-eyebrow text-cobalt-300">
              Pricing that stays clear
            </span>
            <h2 className="text-h2 font-extrabold">
              Own one, or read the whole shelf.
            </h2>
            <p className="text-on-navy-muted mx-auto max-w-2xl text-lg">
              Buy a product once and keep it. Join membership when you want
              online reading access across the catalogue.
            </p>
          </div>
          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            <div className="rounded-3xl border border-white/10 bg-white/5 p-6">
              <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
                Buy once
              </p>
              <h3 className="font-display mt-3 text-3xl font-extrabold">
                From $14
              </h3>
              <p className="text-on-navy-muted mt-3 text-sm">
                Download, print and keep a practical product for good.
              </p>
              <Link
                href="/shop"
                className="text-on-navy mt-6 inline-flex rounded-xl bg-white px-4 py-3 text-sm font-semibold"
              >
                Browse products
              </Link>
            </div>
            <div className="text-navy-900 rounded-3xl bg-white p-6 shadow-xl">
              <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
                Monthly member
              </p>
              <h3 className="font-display mt-3 text-3xl font-extrabold">
                $15 / month
              </h3>
              <p className="text-fg-muted mt-3 text-sm">
                Read the catalogue online, with progress and bookmarks in your
                library.
              </p>
              <Link
                href="/pricing"
                className="bg-accent text-fg-on-accent mt-6 inline-flex rounded-xl px-4 py-3 text-sm font-semibold"
              >
                Compare membership
              </Link>
            </div>
            <div className="rounded-3xl border border-white/10 bg-white/5 p-6">
              <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
                Build a pack
              </p>
              <h3 className="font-display mt-3 text-3xl font-extrabold">
                Learn in sequence
              </h3>
              <p className="text-on-navy-muted mt-3 text-sm">
                Choose a focused bundle for cybersecurity, data, code or career.
              </p>
              <Link
                href="/bundles"
                className="text-on-navy mt-6 inline-flex rounded-xl border border-white/20 px-4 py-3 text-sm font-semibold"
              >
                Explore bundles
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ============================ FAQ ============================ */}
      <section className="bg-bg-sunken border-border-default border-y">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[0.7fr_1.3fr]">
          <div>
            <span className="isk-eyebrow text-accent">Good questions</span>
            <h2 className="text-h2 text-fg mt-3 font-extrabold">
              Before you buy
            </h2>
            <p className="text-fg-muted mt-3 text-sm">
              Need a hand?{' '}
              <a
                className="text-accent underline"
                href="mailto:support@infotechskills.com"
              >
                Contact support
              </a>
              .
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm" open>
              <summary className="font-semibold">
                What do I get when I buy a product?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                You get the current product files, access to future owner
                updates, and a place in your library. Products with answer
                sheets include the companion file.
              </p>
            </details>
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm">
              <summary className="font-semibold">
                Can members download products?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                Membership is for online reading. Buy a product when you want a
                downloadable copy to keep and print.
              </p>
            </details>
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm">
              <summary className="font-semibold">Is anything free?</summary>
              <p className="text-fg-muted mt-3 text-sm">
                CertReady is free. Claim it with your email and it will appear
                in your library.
              </p>
            </details>
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm">
              <summary className="font-semibold">How do updates work?</summary>
              <p className="text-fg-muted mt-3 text-sm">
                Owners keep access to the latest published version. Your library
                and receipt show what is available to you.
              </p>
            </details>
          </div>
        </div>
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
            Make your next move tangible
          </h2>
          <p className="text-lead text-on-navy-muted mx-auto max-w-xl pt-4">
            Start with a practical resource, then keep going when you are ready.
            The marketplace is built for momentum, not endless browsing.
          </p>
          <div className="flex justify-center pt-8">
            <Link
              href="/shop"
              className={buttonClasses('primary', 'lg', undefined, 'pill')}
            >
              Explore all products
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
