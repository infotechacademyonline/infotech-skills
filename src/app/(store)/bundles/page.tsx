import { ArrowRight, Check } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { BuyerBookCover } from '@/features/buyer/components/buyer-book-card';
import { BUNDLES } from '@/features/catalog/bundles';
import { BundleAddToCartButton } from '@/features/catalog/components/bundle-add-to-cart-button';
import { catalog } from '@/features/catalog/server';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = {
  title: 'Bundles',
  description:
    'Build a focused collection of practical Infotech Skills products.',
};

export const dynamic = 'force-dynamic';

export default async function BundlesPage() {
  const bundleViews = await Promise.all(
    BUNDLES.map(async (bundle) => {
      const products = (
        await Promise.all(
          bundle.productSlugs.map((slug) => catalog().getProductPage(slug)),
        )
      ).filter((product): product is NonNullable<typeof product> =>
        Boolean(product),
      );
      const paidTotal = products.reduce(
        (total, product) => total + (product.price?.amountCents ?? 0),
        0,
      );
      return { bundle, products, paidTotal };
    }),
  );
  const allPaid = bundleViews
    .flatMap((view) => view.products)
    .filter((product) => !product.isFree);
  const everythingTotal = allPaid.reduce(
    (total, product) => total + (product.price?.amountCents ?? 0),
    0,
  );

  return (
    <main className="bg-bg-sunken min-h-full">
      <section className="bg-navy-900 text-on-navy relative isolate overflow-hidden">
        <div
          aria-hidden
          className="isk-grid-bg absolute inset-0 -z-10 opacity-60"
        />
        <div className="mx-auto w-full max-w-6xl px-4 py-16 text-center sm:px-6 lg:py-24">
          <p className="text-cobalt-300 text-xs font-bold tracking-[0.2em] uppercase">
            Build your stack
          </p>
          <h1 className="font-display mt-3 text-5xl font-extrabold tracking-tight sm:text-7xl">
            Save time with a focused pack.
          </h1>
          <p className="text-on-navy-muted mx-auto mt-5 max-w-2xl text-lg">
            Grouped learning paths for a real outcome. Add the products you need
            in one click, then finish checkout with the same secure cart.
          </p>
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <section className="bg-navy-900 text-on-navy relative overflow-hidden rounded-3xl p-6 shadow-xl sm:p-10">
          <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <span className="bg-cobalt-300 text-navy-900 inline-flex rounded-full px-3 py-1 text-xs font-bold uppercase">
                Catalogue collection
              </span>
              <h2 className="font-display mt-4 text-3xl font-extrabold sm:text-4xl">
                The complete paid catalogue
              </h2>
              <p className="text-on-navy-muted mt-3 text-base">
                {allPaid.length} practical products for cybersecurity, cloud,
                data, code and career work. Add the whole shelf to your cart and
                review the final total before payment.
              </p>
              <p className="text-on-navy-subtle mt-3 text-sm">
                Current catalogue subtotal:{' '}
                {formatCents(everythingTotal, 'USD')}. Any promotions are
                applied by the checkout service, not by this browser view.
              </p>
            </div>
            <Link
              href="/shop"
              className={buttonClasses('onNavy', 'default', undefined, 'pill')}
            >
              Browse all products <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </section>

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          {bundleViews.map(({ bundle, products, paidTotal }) => {
            // Free claims belong in the catalogue, but a paid cart must only
            // send sellable price rows to checkout. The free CertReady claim
            // remains visible in the pack and can be claimed separately.
            const items = products
              .filter((product) => !product.isFree && product.price)
              .map((product) => ({
                productId: product.id,
                slug: product.slug,
                title: product.title,
                priceLabel: product.priceLabel,
                amountCents: product.price?.amountCents ?? null,
              }));
            return (
              <article
                key={bundle.slug}
                className={
                  bundle.accent === 'violet'
                    ? 'text-on-navy overflow-hidden rounded-3xl bg-violet-600 p-6 shadow-lg sm:p-8'
                    : 'border-border-default bg-bg-raised overflow-hidden rounded-3xl border p-6 shadow-sm sm:p-8'
                }
              >
                <div className="grid gap-6 sm:grid-cols-[11rem_1fr] sm:items-start">
                  <div className="bg-accent-subtle grid grid-cols-2 gap-2 rounded-2xl p-3">
                    {products.slice(0, 4).map((product) => (
                      <BuyerBookCover
                        key={product.slug}
                        slug={product.slug}
                        title={product.title}
                        type={product.type}
                        className="aspect-[3/4] rounded-md shadow-md"
                      />
                    ))}
                  </div>
                  <div>
                    <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
                      {products.length} products
                    </p>
                    <h2 className="font-display mt-2 text-3xl font-extrabold">
                      {bundle.name}
                    </h2>
                    <p
                      className={
                        bundle.accent === 'violet'
                          ? 'text-on-navy-muted mt-2 text-sm'
                          : 'text-fg-muted mt-2 text-sm'
                      }
                    >
                      {bundle.description}
                    </p>
                    <ul className="mt-5 flex flex-col gap-2">
                      {products.map((product) => (
                        <li
                          key={product.slug}
                          className="flex items-start gap-2 text-sm"
                        >
                          <Check
                            className="text-success mt-0.5 size-4 shrink-0"
                            aria-hidden
                          />
                          <span>{product.title}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-current/15 pt-5">
                      <span className="font-display text-2xl font-extrabold">
                        {formatCents(paidTotal, 'USD')} at current prices
                      </span>
                      <BundleAddToCartButton items={items} />
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <section className="border-border-default bg-bg-raised mt-8 flex flex-col gap-4 rounded-3xl border p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h2 className="font-display text-2xl font-bold">
              Rather read than own?
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Membership gives you online reading access across the catalogue.
            </p>
          </div>
          <Link
            href="/pricing"
            className={buttonClasses('primary', 'default', undefined, 'pill')}
          >
            Compare plans <ArrowRight className="size-4" aria-hidden />
          </Link>
        </section>
      </div>
    </main>
  );
}
