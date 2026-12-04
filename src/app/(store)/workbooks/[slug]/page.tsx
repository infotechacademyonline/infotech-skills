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

import { Download, FileText, Printer } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  LEVEL_LABELS,
  PriceTag,
  TrackChip,
  WorkbookCover,
} from '@/features/catalog';
import { catalog } from '@/features/catalog/server';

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

/** What the shopper gets. Fixed for every workbook, so it lives here. */
const INCLUDED = [
  { icon: Download, text: 'Instant download after payment' },
  { icon: FileText, text: 'Yours to keep, including future editions' },
  { icon: Printer, text: 'Printable and screen-friendly' },
] as const;

export default async function WorkbookPage({ params }: Params) {
  const { slug } = await params;
  const product = await catalog().getProductPage(slug);

  if (!product) {
    notFound();
  }

  const primaryTrack = product.tracks[0];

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
                ← All workbooks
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
                <dd className="text-on-navy font-semibold">Printable PDF</dd>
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
              <WorkbookCover
                slug={product.slug}
                title={product.title}
                colourToken={primaryTrack?.colourToken}
              />
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_20rem] lg:gap-16 lg:py-16">
        <article className="flex flex-col gap-5">
          <h2 className="font-display text-fg text-2xl font-bold">
            About this workbook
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
              A full description for this workbook is being written.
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
              Checkout arrives in phase 3 with Stripe. Disabled with a
              reason beside it, rather than a live-looking button that does
              nothing — a dead button is a bug report waiting to happen.
            */}
            <button
              type="button"
              className={buttonClasses('primary', 'lg', 'w-full', 'pill')}
              disabled
            >
              {product.isFree ? 'Get it free' : 'Buy this workbook'}
            </button>
            <p className="text-fg-subtle text-center text-xs">
              Checkout opens soon. Payments are not live yet.
            </p>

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
    </main>
  );
}
