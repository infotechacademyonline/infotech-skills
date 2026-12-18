import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buttonClasses } from '@/components/ui/button';
import {
  ProductCard,
  shopFiltersSchema,
  TrackNotFoundError,
} from '@/features/catalog';
import { catalog } from '@/features/catalog/server';

type Params = { params: Promise<{ slug: string }> };

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const tracks = await catalog().getTracks();
  const track = tracks.find((item) => item.slug === slug);
  return track
    ? {
        title: `${track.name} track`,
        description: `Practical ${track.name} products from Infotech Skills.`,
      }
    : { title: 'Track not found' };
}

export default async function TrackPage({ params }: Params) {
  const { slug } = await params;
  let shop: Awaited<ReturnType<ReturnType<typeof catalog>['getShopPage']>>;
  try {
    shop = await catalog().getShopPage(
      shopFiltersSchema.parse({ track: slug, perPage: 48 }),
    );
  } catch (error) {
    if (error instanceof TrackNotFoundError) notFound();
    throw error;
  }
  if (!shop.activeTrack) notFound();

  return (
    <main className="bg-bg-sunken min-h-full">
      <section className="bg-navy-900 text-on-navy relative isolate overflow-hidden">
        <div
          aria-hidden
          className="isk-grid-bg absolute inset-0 -z-10 opacity-60"
        />
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-16 sm:px-6 lg:py-24">
          <nav aria-label="Breadcrumb" className="text-on-navy-subtle text-sm">
            <Link href="/shop" className="hover:text-on-navy underline">
              Shop
            </Link>
            <span aria-hidden> / </span>
            {shop.activeTrack.name}
          </nav>
          <p className="text-cobalt-300 text-xs font-bold tracking-[0.2em] uppercase">
            Your track
          </p>
          <h1 className="font-display max-w-3xl text-5xl font-extrabold tracking-tight sm:text-7xl">
            {shop.activeTrack.name}
          </h1>
          <p className="text-on-navy-muted max-w-2xl text-lg">
            Work through a focused set of practical resources, from the first
            useful exercise to a finished piece of work you can show.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/bundles"
              className={buttonClasses('primary', 'default', undefined, 'pill')}
            >
              Explore packs <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link
              href="/pricing"
              className={buttonClasses('onNavy', 'default', undefined, 'pill')}
            >
              Read with membership
            </Link>
          </div>
        </div>
      </section>
      <section className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
              Your path
            </p>
            <h2 className="font-display mt-2 text-3xl font-extrabold">
              Build your skills in this order
            </h2>
          </div>
          <p className="text-fg-muted text-sm">
            {shop.total} products in this track
          </p>
        </div>
        <ul className="mt-8 grid list-none gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {shop.products.map((product) => (
            <li key={product.slug}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
