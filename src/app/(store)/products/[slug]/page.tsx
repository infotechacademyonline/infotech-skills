/**
 * workbooks/[slug]/page.tsx
 * One workbook's page, at /products/cloud-security.
 *
 * `[slug]` in the folder name makes this a dynamic route: one file serves
 * every workbook, and the segment arrives as params.slug.
 *
 * Three things worth reading closely:
 *
 * 1. generateStaticParams lists the slugs at build time, so these pages can
 *    be rendered once and served as static files instead of hitting the
 *    database on every visit. It asks the service for VISIBLE slugs only,
 *    so a draft never gets a prebuilt page.
 *
 * 2. generateMetadata runs separately from the page to produce the <title>
 *    and social-preview tags. Both call getProductPage; Next.js dedupes
 *    that within a render, so it is one query, not two.
 *
 * 3. notFound() for a missing slug. Returning a nice "not found" panel with
 *    a 200 status would tell every crawler the page exists.
 */

import {
  ChevronDown,
  Download,
  FileText,
  LockKeyhole,
  Printer,
  Star,
} from 'lucide-react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  LEVEL_LABELS,
  PRODUCT_TYPE_LABELS,
  PriceTag,
  ProductCard,
  ProductCover,
  shopFiltersSchema,
  TrackChip,
} from '@/features/catalog';
import { ProductDescription } from '@/features/catalog/components/product-description';
import { ProductStory } from '@/features/catalog/components/product-story';
import { WishlistButton } from '@/features/catalog/components/wishlist-button';
import { productCopy } from '@/features/catalog/product-copy';
import { catalog } from '@/features/catalog/server';
import { blockShows } from '@/features/catalog/story';
import { AddToCartButton } from '@/features/checkout/components/add-to-cart-button';
import { BuyButton } from '@/features/checkout/components/buy-button';
import { paymentsAreConfigured } from '@/features/checkout/server';
import { ReviewPanel } from '@/features/reviews/components/review-panel';
import { reviews } from '@/features/reviews/server';
import { photoForTrack, photoUrl } from '@/lib/photography';

type Params = { params: Promise<{ slug: string }> };

/*
 * Rendered on demand and then CACHED for five minutes, rather than
 * prerendered when the image is built.
 *
 * This replaced a generateStaticParams that listed every visible slug at
 * build time. Two things were wrong with that, and the Docker build only
 * exposed the first:
 *
 * 1. The build needed a database. `docker build` has no network to one and
 *    should not: a build that reaches into infrastructure is not
 *    reproducible, and handing it credentials is how credentials leak.
 *
 * 2. The worse one. Prerendering baked the CATALOGUE into the image. The
 *    catalogue lives in a database that editors change; the image is built
 *    once per deploy. So publishing a workbook would not have appeared on
 *    the site until somebody rebuilt and redeployed - and nobody would have
 *    understood why, because the database plainly contained the row.
 *
 * What happens instead: the first request for a workbook renders it and
 * stores the result. Every request after that is served from that cache,
 * which is as fast as a static file. Five minutes later the next request
 * triggers a quiet re-render in the background. So an editor's change
 * appears within five minutes, with no deploy, and visitors never wait for
 * it.
 *
 * The cost is honest: the very first visitor after a deploy, or after the
 * window expires, pays for one database query. The blueprint's section 15
 * read cache will take even that away.
 */
export const revalidate = 300;

/*
 * Deliberately EMPTY, and deliberately still here.
 *
 * Returning no slugs means nothing is prerendered at build time, which is
 * what keeps the Docker build hermetic. But the function's presence is
 * what puts this route in Next's incremental-static mode at all: deleting
 * it made the route fully dynamic - measured, not assumed, with
 * `curl -I` returning `no-store` on every hit and the build table showing
 * `f (Dynamic)` instead of a cached route.
 *
 * So: no paths known at build, every path generated on first request and
 * then cached for `revalidate` seconds. `dynamicParams` defaults to true,
 * which is what allows a slug that was not in this list to be served at
 * all rather than 404.
 */
export function generateStaticParams(): { slug: string }[] {
  return [];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const product = await catalog().getProductPage(slug);

  if (!product) {
    return { title: 'Product not found' };
  }

  return {
    title: product.seoTitle,
    description: product.seoDescription ?? undefined,
    /* So a link pasted into WhatsApp or LinkedIn shows the right card. */
    openGraph: {
      title: product.seoTitle,
      description: product.seoDescription ?? undefined,
      type: 'website',
    },
  };
}

/** What the shopper gets. The promise stays useful across every format. */
const INCLUDED = [
  { icon: Download, text: 'Instant access after payment' },
  { icon: FileText, text: 'Yours to keep, including future editions' },
  { icon: Printer, text: 'Built for real work, on your terms' },
] as const;

export default async function ProductPage({ params }: Params) {
  const { slug } = await params;
  const product = await catalog().getProductPage(slug);

  if (!product) {
    notFound();
  }

  const primaryTrack = product.tracks[0];
  const trackPhoto = primaryTrack ? photoForTrack(primaryTrack.slug) : null;
  const publishedReviews = await reviews().listPublished(product.id);
  const copy = productCopy(product.slug, primaryTrack?.slug);

  /*
   * Asked once, here, because the answer decides both which description
   * branch renders and whether the generic heading above it appears. A
   * story that exists but has every block switched off or empty counts
   * as no story, so the page falls back rather than showing a gap.
   */
  const hasStory = product.storyBlocks?.some(blockShows) ?? false;
  const related = primaryTrack
    ? await catalog().getShopPage(
        shopFiltersSchema.parse({ track: primaryTrack.slug, perPage: 5 }),
      )
    : null;
  const relatedProducts =
    related?.products
      .filter((item) => item.slug !== product.slug)
      .slice(0, 4) ?? [];

  return (
    <main>
      {/*
        The navy header band, same device as the home hero and the shop
        header: the page opens on a fixed-colour surface, so every colour
        inside it comes from the `on-navy` tokens rather than --isk-fg,
        which flips to dark ink in light mode and would vanish.
      */}
      <section className="bg-navy-900 relative isolate overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(75%_120%_at_80%_0%,var(--isk-cobalt-700)_0%,transparent_62%)] opacity-70"
        />
        {/*
          A photograph keyed to the workbook's own track, behind the
          header band. It is deliberately faint: this page already has
          a cover, a title and a price competing for the eye, and the
          picture's job is to say what KIND of work this is before any
          of them are read.

          `photoForTrack` returns null for a track with no photograph,
          and that is handled rather than papered over with a stand-in:
          a cloud photo on a networking workbook would be quietly
          telling the visitor something untrue about what they are
          about to pay for.
        */}
        {trackPhoto && (
          <Image
            src={photoUrl(trackPhoto, 1600)}
            alt=""
            fill
            sizes="100vw"
            className="absolute inset-0 -z-10 object-cover opacity-25"
          />
        )}
        <div aria-hidden className="isk-grid-bg absolute inset-0 -z-10" />

        {/*
          Text left, cover right. `lg:grid-cols-[1fr_18rem]` rather than two
          equal columns: the cover has a fixed 3:4 shape, so giving it a
          fraction of a wide screen would blow it up to the height of a door.
        */}
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:items-start lg:gap-16 lg:py-16">
          <div className="flex flex-col gap-5">
            {/* A back link, not a browser-back button: this page is reachable
                directly from a search result, where there is nothing to go
                back to. */}
            <nav aria-label="Breadcrumb">
              <Link
                href="/shop"
                className="isk-eyebrow text-on-navy-subtle hover:text-on-navy underline-offset-4 transition-colors hover:underline"
              >
                ← All products
              </Link>
            </nav>

            <div className="flex flex-wrap items-center gap-2">
              {product.tracks.map((track) => (
                <TrackChip
                  key={track.id}
                  name={track.name}
                  colourToken={track.colourToken}
                />
              ))}
              {product.isFree && <Badge tone="free">Free</Badge>}
            </div>

            <h1 className="font-display text-on-navy max-w-2xl text-3xl font-extrabold tracking-tight text-balance sm:text-4xl lg:text-5xl">
              {product.title}
            </h1>

            <p className="text-on-navy-muted max-w-2xl text-lg">
              {product.subtitle ?? copy.promise}
            </p>

            {/*
              Facts a shopper asks for before buying. Each is rendered only
              when it exists: no version is published yet for most of these,
              and "null pages" on a sales page is worse than no line at all.
            */}
            <dl className="mt-2 flex flex-wrap gap-x-10 gap-y-4 border-t border-white/10 pt-5 text-sm">
              <div className="flex flex-col gap-1">
                <dt className="isk-eyebrow text-on-navy-subtle">Level</dt>
                <dd className="text-on-navy font-semibold">
                  {LEVEL_LABELS[product.level] ?? product.level}
                </dd>
              </div>
              {product.pageCount !== null && (
                <div className="flex flex-col gap-1">
                  <dt className="isk-eyebrow text-on-navy-subtle">Pages</dt>
                  <dd className="text-on-navy font-semibold">
                    {product.pageCount}
                  </dd>
                </div>
              )}
              {product.versionLabel !== null && (
                <div className="flex flex-col gap-1">
                  <dt className="isk-eyebrow text-on-navy-subtle">Edition</dt>
                  <dd className="text-on-navy font-semibold">
                    {product.versionLabel}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/*
            The cover. `aria-hidden` on the art itself (inside the
            component) because the title is already the <h1> two inches
            away - reading the same words twice tells a screen-reader user
            nothing and costs them time.
          */}
          <div className="shadow-accent relative mx-auto w-full max-w-[18rem] overflow-hidden rounded-xl ring-1 ring-white/15">
            <div className="aspect-[3/4] w-full">
              {product.thumbnailUrl ? (
                <Image
                  src={product.thumbnailUrl}
                  alt={`Thumbnail for ${product.title}`}
                  fill
                  sizes="(min-width: 1024px) 18rem, 75vw"
                  className="object-cover"
                />
              ) : (
                <ProductCover
                  slug={product.slug}
                  title={product.title}
                  type={product.type}
                  colourToken={primaryTrack?.colourToken}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_20rem] lg:gap-16 lg:py-16">
        <article className="flex flex-col gap-5">
          {/*
            Three ways a product page can describe itself, in the order
            they were built. A block story wins when it has something to
            show; the Markdown is what the workbooks published before the
            block editor existed still use; the last branch is for a
            workbook nobody has written up at all.

            The "About this product" heading is dropped for a block story
            because that story opens with its own headline, and two
            headings stacked read as a mistake.
          */}
          {hasStory ? (
            <ProductStory blocks={product.storyBlocks ?? []} />
          ) : (
            <>
              <h2 className="font-display text-fg text-2xl font-bold">
                About this product
              </h2>
              {product.descriptionMd ? (
                /*
                 * max-w-prose, not the full column. A line of text past about
                 * 75 characters is measurably harder to read, because the eye
                 * loses its place on the return sweep.
                 */
                <ProductDescription source={product.descriptionMd} />
              ) : (
                <div className="text-fg-muted max-w-prose space-y-4 leading-relaxed">
                  <p>{copy.promise}</p>
                  <p>
                    This product is structured as short, practical work. Each
                    lab gives you a clear starting point, a decision to make and
                    an artefact or explanation to keep when you finish.
                  </p>
                </div>
              )}
            </>
          )}
        </article>

        {/*
          The buy panel. `lg:sticky` keeps the price in view while the
          description scrolls on a wide screen, and does nothing on a phone,
          where a sticky panel would eat half the display. `self-start` is
          required: a stretched grid item has nothing left to stick to, so
          position: sticky would silently do nothing.
        */}
        {/* `id` is the target of the story's closing button. */}
        <aside id="buy" className="lg:sticky lg:top-24 lg:self-start">
          <Card className="flex flex-col gap-5 p-6">
            <PriceTag
              priceLabel={product.priceLabel}
              isFree={product.isFree}
              membersIncluded={product.membersIncluded}
              size="lg"
            />

            {/*
              `paymentsAreConfigured()` is read HERE, on the server, and
              passed down as a boolean. The alternative - letting the button
              ask - would mean a Client Component importing the module that
              reads the secret key, which `server-only` rightly refuses.
            */}
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <BuyButton
                  productId={product.id}
                  productSlug={product.slug}
                  isFree={product.isFree}
                  paymentsEnabled={paymentsAreConfigured()}
                />
              </div>
              {!product.isFree && <WishlistButton productId={product.id} />}
            </div>

            {!product.isFree && (
              <AddToCartButton
                item={{
                  productId: product.id,
                  slug: product.slug,
                  title: product.title,
                  priceLabel: product.priceLabel,
                  amountCents: product.price?.amountCents ?? null,
                }}
              />
            )}

            <ul className="border-border-default text-fg-muted flex list-none flex-col gap-3 border-t p-0 pt-5 text-sm">
              {INCLUDED.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-2.5">
                  {/* The icon is decoration beside text that already says
                      it, so it is hidden from assistive tech. */}
                  <Icon
                    className="text-accent mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </Card>
        </aside>
      </div>

      <section className="border-border-default bg-bg-sunken border-y">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:py-16">
          <div>
            <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
              What you will learn
            </p>
            <h2 className="font-display mt-3 text-3xl font-extrabold">
              {copy.promise}
            </h2>
            <ul className="mt-6 flex list-none flex-col gap-3 p-0">
              {copy.learn.map((point) => (
                <li key={point} className="flex items-start gap-3 text-sm">
                  <span className="bg-success/15 text-success grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold">
                    ✓
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm sm:p-7">
            <div className="flex items-center justify-between gap-4 border-b pb-4">
              <h2 className="font-display text-2xl font-bold">
                Inside this product
              </h2>
              <span className="text-fg-muted text-sm">
                {product.pageCount
                  ? `${product.pageCount} pages`
                  : `${copy.labs.length} labs`}
              </span>
            </div>
            <ol className="divide-border-default divide-y">
              {copy.labs.map((lab, index) => (
                <li key={lab.title}>
                  <details className="group py-4">
                    <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                      <span className="text-accent w-12 shrink-0 font-mono text-xs font-bold">
                        LAB {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="font-semibold">{lab.title}</span>
                      <ChevronDown
                        className="text-fg-muted ml-auto size-4 transition-transform group-open:rotate-180"
                        aria-hidden
                      />
                    </summary>
                    <p className="text-fg-muted mt-3 pl-12 text-sm">
                      {lab.summary}
                    </p>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-12 sm:px-6 lg:grid-cols-3 lg:py-16">
        <div className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm">
          <FileText className="text-accent size-5" aria-hidden />
          <h2 className="font-display mt-4 text-xl font-bold">Format</h2>
          <p className="text-fg-muted mt-2 text-sm">
            {PRODUCT_TYPE_LABELS[product.type] ?? product.type}
            {product.pageCount ? ` · ${product.pageCount} pages` : ''}
          </p>
        </div>
        <div className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm">
          <Download className="text-accent size-5" aria-hidden />
          <h2 className="font-display mt-4 text-xl font-bold">What you get</h2>
          <p className="text-fg-muted mt-2 text-sm">
            {product.includesAnswerSheet
              ? 'Workbook plus companion answer sheet for buyers.'
              : 'The complete product file, with updates available to owners.'}
          </p>
        </div>
        <div className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm">
          <LockKeyhole className="text-accent size-5" aria-hidden />
          <h2 className="font-display mt-4 text-xl font-bold">Access</h2>
          <p className="text-fg-muted mt-2 text-sm">
            {product.membersIncluded
              ? 'Read online with membership, or buy it to download and keep.'
              : 'Buy once for permanent access to your files.'}
          </p>
        </div>
      </section>

      {relatedProducts.length > 0 && (
        <section className="border-border-default border-t">
          <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-display text-3xl font-extrabold">
                You might also like
              </h2>
              <Link href="/shop" className="text-accent text-sm font-semibold">
                All products →
              </Link>
            </div>
            <ul className="mt-7 grid list-none gap-5 p-0 sm:grid-cols-2 lg:grid-cols-4">
              {relatedProducts.map((item) => (
                <li key={item.slug}>
                  <ProductCard product={item} showTypeBadge={false} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
        <div className="mb-5 flex items-center gap-2">
          <Star className="text-warm size-5 fill-current" aria-hidden />
          <h2 className="font-display text-2xl font-bold">What buyers say</h2>
        </div>
        <ReviewPanel
          productId={product.id}
          slug={product.slug}
          reviews={publishedReviews.map((review) => ({
            ...review,
            createdAt: review.createdAt.toISOString(),
          }))}
        />
      </div>
    </main>
  );
}
