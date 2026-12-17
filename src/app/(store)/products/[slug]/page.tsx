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

import { Download, FileText, Printer } from 'lucide-react';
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
  ProductCover,
  TrackChip,
} from '@/features/catalog';
import { WishlistButton } from '@/features/catalog/components/wishlist-button';
import { catalog } from '@/features/catalog/server';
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

            {product.subtitle && (
              <p className="text-on-navy-muted max-w-2xl text-lg">
                {product.subtitle}
              </p>
            )}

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
              <div className="flex flex-col gap-1">
                <dt className="isk-eyebrow text-on-navy-subtle">Format</dt>
                <dd className="text-on-navy font-semibold">
                  {PRODUCT_TYPE_LABELS[product.type] ?? product.type}
                </dd>
              </div>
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
          <h2 className="font-display text-fg text-2xl font-bold">
            About this product
          </h2>
          {product.descriptionMd ? (
            /*
             * max-w-prose, not the full column. A line of text past about
             * 75 characters is measurably harder to read, because the eye
             * loses its place on the return sweep.
             */
            <div className="text-fg-muted max-w-prose leading-relaxed whitespace-pre-line">
              {product.descriptionMd}
            </div>
          ) : (
            /*
             * Honest placeholder. Blueprint section 4 lists the product
             * descriptions as still unwritten, and inventing marketing copy
             * here would put promises on a sales page that nobody approved.
             */
            <p className="text-fg-subtle text-sm italic">
              A full description for this product is being written.
            </p>
          )}
        </article>

        {/*
          The buy panel. `lg:sticky` keeps the price in view while the
          description scrolls on a wide screen, and does nothing on a phone,
          where a sticky panel would eat half the display. `self-start` is
          required: a stretched grid item has nothing left to stick to, so
          position: sticky would silently do nothing.
        */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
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

      <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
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
