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

import { ArrowRight, BookOpen, Download, Rocket, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { HeroNetwork } from '@/components/visual/hero-network';
import { StoreTrackGrid } from '@/components/visual/store-track-grid';
import { ProductCover, shopFiltersSchema } from '@/features/catalog';
import { BUNDLES } from '@/features/catalog/bundles';
import { StorefrontFeaturedCard } from '@/features/catalog/components/storefront-featured-card';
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
    step: 'Pick a workbook',
    Icon: BookOpen,
    body: 'Choose by track, level or goal. Peek at sample pages before you decide.',
  },
  {
    step: 'Practise the labs',
    Icon: Download,
    body: 'Work through real, step-by-step tasks. Read online or print your own copy.',
  },
  {
    step: 'Prove your skills',
    Icon: Rocket,
    body: 'Turn finished labs into portfolio work you can show in interviews.',
  },
] as const;

const PATH_STEPS = [
  {
    label: 'Start',
    body: 'Get oriented with one focused, practical win.',
    items: [
      ['CertReady', 'certready'],
      ['IT Career Pathfinder Lab', 'it-career-pathfinder'],
      ['AI Skills Pathfinder', 'ai-skills-pathfinder'],
    ],
  },
  {
    label: 'Build',
    body: 'Make proof while you build the skill behind it.',
    items: [
      ['Python Automation Builder', 'python-automation-builder'],
      ['SQL Performance', 'sql-performance'],
      ['Azure Deployment Lab', 'azure-deployment-lab'],
      ['Cloud Security', 'cloud-security'],
    ],
  },
  {
    label: 'Get hired',
    body: 'Turn finished work into a story an employer can understand.',
    items: [
      ['Code to Portfolio', 'code-to-portfolio'],
      ['IT Job Ready', 'it-job-ready'],
      ['Power BI Portfolio Mastery', 'power-bi-portfolio-mastery'],
    ],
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
    shopFiltersSchema.parse({ perPage: 24 }),
  );
  const bySlug = new Map(
    featured.products.map((product) => [product.slug, product]),
  );
  const heroProducts = [
    'trace-incident-investigation',
    'power-bi-portfolio-mastery',
    'python-automation-builder',
    'it-job-ready',
  ]
    .map((slug) => bySlug.get(slug))
    .filter((product): product is (typeof featured.products)[number] =>
      Boolean(product),
    );
  const featuredShelf = [
    'trace-incident-investigation',
    'power-bi-portfolio-mastery',
    'python-automation-builder',
    'certready',
  ]
    .map((slug) => bySlug.get(slug))
    .filter((product): product is (typeof featured.products)[number] =>
      Boolean(product),
    );

  return (
    <main className="flex flex-col">
      {/* ============================ Hero ============================ */}
      <section className="bg-navy-900 text-on-navy relative isolate overflow-hidden">
        <div
          aria-hidden
          className="isk-grid-bg absolute inset-0 -z-10 opacity-60"
        />
        <HeroNetwork className="isk-fade-edges absolute inset-0 -z-10 h-full w-full" />
        <Image
          src={photoUrl(PHOTOS.hero, 2000)}
          alt=""
          fill
          priority
          sizes="100vw"
          className="absolute inset-0 -z-10 object-cover opacity-10"
        />

        <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_0.85fr] lg:gap-6 lg:py-20">
          <div className="flex max-w-2xl flex-col gap-5">
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 backdrop-blur">
              <Sparkles className="text-cobalt-300 size-3.5" aria-hidden />
              <span className="isk-eyebrow text-on-navy-muted">
                Get the CertReady workbook with just your email
              </span>
            </span>
            <h1 className="isk-display text-on-navy max-w-3xl text-balance">
              Hands-on IT workbooks that get you{' '}
              <span className="text-cobalt-300">job-ready.</span>
            </h1>
            <p className="text-lead text-on-navy-muted max-w-xl">
              Real labs in cybersecurity, cloud, data, code and networking. Buy
              a workbook to keep, or join and read them all online.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/shop"
                className={buttonClasses('primary', 'lg', undefined, 'pill')}
              >
                Browse workbooks <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link
                href="/products/certready"
                className={buttonClasses('onNavy', 'lg', undefined, 'pill')}
              >
                Get the free CertReady
              </Link>
            </div>
            <dl className="mt-2 flex flex-wrap gap-0 border-t border-white/10 pt-5">
              {[
                { label: 'hands-on workbooks', value: String(featured.total) },
                {
                  label: 'career tracks',
                  value: String(featured.tracks.length),
                },
                { label: 'updates for owners', value: 'Free' },
              ].map((stat, index) => (
                <div
                  key={stat.label}
                  className={`flex min-w-28 flex-col gap-1 pr-6 ${index > 0 ? 'border-l border-white/10 pl-6' : ''}`}
                >
                  <dd className="font-display text-on-navy text-2xl font-extrabold">
                    {stat.value}
                  </dd>
                  <dt className="text-on-navy-subtle text-[10px] uppercase">
                    {stat.label}
                  </dt>
                </div>
              ))}
            </dl>
          </div>

          <div
            className="relative mx-auto hidden h-[25rem] w-full max-w-[31rem] lg:block"
            aria-hidden
          >
            {heroProducts.map((product, index) => (
              <div
                key={product.slug}
                className={`absolute w-36 overflow-hidden rounded-xl shadow-2xl ring-1 ring-white/20 ${
                  index === 0
                    ? 'top-8 left-8 rotate-[-9deg]'
                    : index === 1
                      ? 'top-0 left-1/2 rotate-[5deg]'
                      : index === 2
                        ? 'top-14 right-2 rotate-[10deg]'
                        : 'bottom-2 left-1/3 rotate-[-3deg]'
                }`}
              >
                <ProductCover
                  slug={product.slug}
                  title={product.title}
                  type={product.type}
                  colourToken={product.tracks[0]?.colourToken}
                  className="aspect-[3/4]"
                />
              </div>
            ))}
            <div className="bg-bg-raised text-fg absolute right-0 bottom-8 rounded-xl px-4 py-3 text-xs shadow-xl">
              <strong className="block">✓ Lab 3 complete</strong>
              <span className="text-fg-muted">Progress saved</span>
            </div>
          </div>
        </div>
      </section>

      {/* =========================== Tracks =========================== */}
      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-col gap-3 pb-10">
          <span className="isk-eyebrow text-accent">Pick your track</span>
          <h2 className="text-h2 text-fg max-w-xl font-extrabold">
            Six paths into tech. One place to practise.
          </h2>
          <p className="text-lead text-fg-muted max-w-xl">
            Choose the work you want to get better at, then follow a practical
            path from first lab to finished proof.
          </p>
        </div>

        {/* Static cards keep the storefront quick and match the compact
            editorial track grid in the reference design. */}
        <StoreTrackGrid tracks={[...featured.tracks]} />
      </section>

      {/* ======================== Featured ======================== */}
      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6 pb-10">
          <div className="flex flex-col gap-3">
            <span className="isk-eyebrow text-accent">Featured</span>
            <h2 className="text-h2 text-fg font-extrabold">Start with these</h2>
          </div>
          <Link
            href="/shop"
            className="text-accent inline-flex items-center gap-2 text-sm font-semibold hover:underline"
          >
            Browse all workbooks{' '}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        <ul className="grid list-none grid-cols-1 gap-x-5 gap-y-12 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {featuredShelf.map((product) => (
            <li key={product.slug}>
              <StorefrontFeaturedCard product={product} />
            </li>
          ))}
        </ul>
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
                className={`flex flex-col gap-4 rounded-2xl border p-6 shadow-sm ${index === 1 ? 'bg-navy-900 text-on-navy border-navy-900' : 'border-border-default bg-bg-raised'}`}
              >
                <span
                  className={`${index === 1 ? 'text-cobalt-300 bg-white/10' : 'bg-accent-subtle text-accent'} grid size-11 place-items-center rounded-md`}
                >
                  <item.Icon className="size-5" aria-hidden="true" />
                </span>
                <span
                  className={`font-display text-4xl font-extrabold ${index === 1 ? 'text-on-navy' : 'text-fg'}`}
                >
                  0{index + 1}
                </span>
                <h3
                  className={`text-h3 font-bold ${index === 1 ? 'text-on-navy' : 'text-fg'}`}
                >
                  {item.step}
                </h3>
                <p
                  className={`text-sm ${index === 1 ? 'text-on-navy-muted' : 'text-fg-muted'}`}
                >
                  {item.body}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ========================== Path ========================== */}
      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-col gap-3 pb-10">
          <span className="isk-eyebrow text-accent">A clear path</span>
          <h2 className="text-h2 text-fg font-extrabold">
            From first lab to first offer.
          </h2>
        </div>
        <ol className="relative grid list-none gap-10 p-0 lg:grid-cols-3 lg:gap-8">
          {PATH_STEPS.map((step, index) => (
            <li
              key={step.label}
              className="border-accent/20 relative border-l-2 pl-6 lg:border-t-2 lg:border-l-0 lg:pt-6 lg:pl-0"
            >
              <span
                className="bg-accent text-fg-on-accent absolute top-0 -left-[9px] grid size-4 rounded-full lg:top-[-9px] lg:left-0"
                aria-hidden
              />
              <span className="text-accent text-xs font-bold tracking-[0.16em] uppercase">
                0{index + 1} · {step.label}
              </span>
              <p className="text-fg-muted mt-2 text-sm">{step.body}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {step.items.map(([title, slug]) => (
                  <Link
                    key={slug}
                    href={`/products/${slug}`}
                    className="bg-bg-sunken text-fg hover:border-accent rounded-full border border-transparent px-3 py-2 text-xs font-semibold transition-colors"
                  >
                    {title}
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ========================== Membership ========================== */}
      <section className="bg-navy-900 text-on-navy relative isolate overflow-hidden">
        <div
          aria-hidden
          className="isk-grid-bg absolute inset-0 -z-10 opacity-50"
        />
        <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col gap-3 text-center">
            <span className="isk-eyebrow text-cobalt-300">Pricing</span>
            <h2 className="text-h2 font-extrabold">
              Own it, or read them all.
            </h2>
            <p className="text-on-navy-muted mx-auto max-w-2xl text-lg">
              Buy once to download and keep. Join to read every workbook online.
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

      {/* =========================== Bundles =========================== */}
      <section className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6 pb-8">
          <div className="flex flex-col gap-3">
            <span className="isk-eyebrow text-accent">Bundles</span>
            <h2 className="text-h2 text-fg font-extrabold">
              Save more with a pack
            </h2>
          </div>
          <Link
            href="/bundles"
            className="text-accent text-sm font-semibold hover:underline"
          >
            All bundles →
          </Link>
        </div>
        <ul className="grid list-none gap-3 p-0 md:grid-cols-3">
          {BUNDLES.slice(0, 3).map((bundle, index) => (
            <li key={bundle.slug}>
              <Link
                href="/bundles"
                className={`group flex min-h-36 flex-col justify-between rounded-2xl p-5 transition-transform hover:-translate-y-1 ${index === 0 ? 'text-navy-900 bg-[#eef2ff]' : index === 1 ? 'text-navy-900 bg-[#e8f4ff]' : 'text-on-navy bg-[#5145e5]'}`}
              >
                <span className="flex -space-x-3" aria-hidden>
                  {[0, 1, 2].map((cover) => (
                    <span
                      key={cover}
                      className={`h-10 w-8 rounded-sm shadow-lg ${cover === 1 ? 'rotate-6' : cover === 2 ? 'rotate-12' : '-rotate-6'} ${index === 2 ? ['bg-[#2b2582]', 'bg-[#817bff]', 'bg-white'][cover] : ['bg-navy-900', 'bg-[#2d64e8]', 'bg-cobalt-300'][cover]}`}
                    />
                  ))}
                </span>
                <span>
                  <strong className="font-display block text-lg font-bold">
                    {bundle.name}
                  </strong>
                  <span className="mt-1 block text-xs opacity-75">
                    {bundle.productSlugs.length} workbooks · save 30–40%
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* =========================== Reviews =========================== */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6">
        <div className="flex flex-col gap-3 pb-8">
          <span className="isk-eyebrow text-accent">From learners</span>
          <h2 className="text-h2 text-fg font-extrabold">What buyers say</h2>
        </div>
        <div className="border-border-default bg-bg-sunken rounded-2xl border px-6 py-8 text-center">
          <p className="text-fg-muted text-sm">
            Verified buyer reviews will appear here as customers share how they
            used their workbooks.
          </p>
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
                What do I get when I buy a workbook?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                A PDF with your name on each page, plus any answer sheet that
                comes with it. Download it, print it, and keep it for good.
                Updates are free.
              </p>
            </details>
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm">
              <summary className="font-semibold">
                Can members download workbooks?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                Membership is for online reading. Buy a product when you want a
                downloadable copy to keep and print.
              </p>
            </details>
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm">
              <summary className="font-semibold">
                What happens if I cancel my membership?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                Your purchased workbooks stay in your library. Membership
                reading access continues until the end of your billing period.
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
              <summary className="font-semibold">Can I get a refund?</summary>
              <p className="text-fg-muted mt-3 text-sm">
                If a purchase is not right for you, contact support and we will
                review it against the refund policy.
              </p>
            </details>
          </div>
        </div>
      </section>

      {/* ======================== Newsletter ========================= */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6">
        <div className="bg-accent relative isolate overflow-hidden rounded-3xl px-6 py-10 sm:px-12">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10"
            style={{
              background:
                'linear-gradient(135deg, rgba(255,255,255,.08), transparent 55%)',
            }}
          />
          <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-h2 text-fg-on-accent max-w-xs leading-none font-extrabold">
                Hear about new workbooks first
              </h2>
              <p className="text-fg-on-accent/80 mt-3 text-sm">
                Now and then, never spam. Unsubscribe any time.
              </p>
            </div>
            <form
              action="/sign-up"
              method="get"
              className="flex w-full max-w-md gap-2"
            >
              <label htmlFor="newsletter-email" className="sr-only">
                Email address
              </label>
              <input
                id="newsletter-email"
                name="email"
                type="email"
                required
                placeholder="you@email.com"
                className="bg-bg-raised text-fg placeholder:text-fg-subtle h-12 min-w-0 flex-1 rounded-xl border-0 px-4 text-sm outline-none"
              />
              <button
                type="submit"
                className="bg-navy-900 text-on-navy h-12 rounded-xl px-5 text-sm font-bold"
              >
                Subscribe
              </button>
            </form>
          </div>
        </div>
      </section>
    </main>
  );
}
