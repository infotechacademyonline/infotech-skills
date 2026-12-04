/**
 * workbooks/[slug]/page.tsx
 * One workbook's page, at /workbooks/cloud-security.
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
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { catalog, LEVEL_LABELS, PriceTag, TrackChip } from '@/features/catalog';

type Params = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  const slugs = await catalog().getVisibleSlugs();
  return slugs.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const product = await catalog().getProductPage(slug);

  if (!product) {
    return { title: 'Workbook not found' };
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

export default async function WorkbookPage({ params }: Params) {
  const { slug } = await params;
  const product = await catalog().getProductPage(slug);

  if (!product) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:py-14">
      {/* A back link, not a browser-back button: this page is reachable
          directly from a search result, where there is nothing to go back to. */}
      <Link
        href="/shop"
        className="text-fg-muted hover:text-fg text-sm underline-offset-4 hover:underline"
      >
        ← All workbooks
      </Link>

      <div className="grid grid-cols-1 gap-10 pt-6 lg:grid-cols-[1fr_20rem]">
        <article className="flex flex-col gap-6">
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

          <div className="flex flex-col gap-3">
            <h1 className="text-fg text-3xl font-bold sm:text-4xl">
              {product.title}
            </h1>
            {product.subtitle && (
              <p className="text-fg-muted text-lg">{product.subtitle}</p>
            )}
          </div>

          <dl className="border-border-default flex flex-wrap gap-x-8 gap-y-3 border-y py-4 text-sm">
            <div className="flex gap-2">
              <dt className="text-fg-subtle">Level</dt>
              <dd className="text-fg font-medium">
                {LEVEL_LABELS[product.level] ?? product.level}
              </dd>
            </div>
            {/*
              Facts a shopper asks for before buying. Each is rendered only
              when it exists: no version is published yet for most of these,
              and "null pages" on a sales page is worse than no line at all.
            */}
            {product.pageCount !== null && (
              <div className="flex gap-2">
                <dt className="text-fg-subtle">Pages</dt>
                <dd className="text-fg font-medium">{product.pageCount}</dd>
              </div>
            )}
            {product.versionLabel !== null && (
              <div className="flex gap-2">
                <dt className="text-fg-subtle">Edition</dt>
                <dd className="text-fg font-medium">{product.versionLabel}</dd>
              </div>
            )}
            <div className="flex gap-2">
              <dt className="text-fg-subtle">Format</dt>
              <dd className="text-fg font-medium">Printable PDF</dd>
            </div>
          </dl>

          {product.descriptionMd ? (
            <div className="text-fg-muted leading-relaxed whitespace-pre-line">
              {product.descriptionMd}
            </div>
          ) : (
            /*
             * Honest placeholder. Blueprint section 4 lists the product
             * descriptions as still unwritten, and inventing marketing copy
             * here would put promises on a sales page that nobody approved.
             */
            <p className="text-fg-subtle text-sm italic">
              A full description for this workbook is being written.
            </p>
          )}
        </article>

        {/*
          The buy panel. `lg:sticky` keeps the price in view while the
          description scrolls on a wide screen, and does nothing on a phone,
          where a sticky panel would eat half the display.
        */}
        <aside className="lg:sticky lg:top-8 lg:self-start">
          <Card className="flex flex-col gap-5 p-6">
            <PriceTag
              priceLabel={product.priceLabel}
              isFree={product.isFree}
              membersIncluded={product.membersIncluded}
              size="lg"
            />

            {/*
              Checkout arrives in phase 3 with Stripe. Disabled with a
              reason beside it, rather than a live-looking button that does
              nothing — a dead button is a bug report waiting to happen.
            */}
            <button
              type="button"
              className={buttonClasses('primary', 'lg')}
              disabled
            >
              {product.isFree ? 'Get it free' : 'Buy this workbook'}
            </button>
            <p className="text-fg-subtle text-center text-xs">
              Checkout opens soon. Payments are not live yet.
            </p>

            <ul className="text-fg-muted flex list-none flex-col gap-2 p-0 pt-1 text-sm">
              <li>Instant download after payment</li>
              <li>Yours to keep, including future editions</li>
              <li>Printable and screen-friendly</li>
            </ul>
          </Card>
        </aside>
      </div>
    </main>
  );
}
