/**
 * Compact product card used by the storefront's featured shelf.
 *
 * This is intentionally different from the catalogue card: the reference
 * storefront keeps the home page editorial and lightweight, while /shop
 * remains the place for full filtering and comparison.
 */
import Image from 'next/image';
import Link from 'next/link';
import { AddToCartButton } from '@/features/checkout/components/add-to-cart-button';
import { LEVEL_LABELS, PRODUCT_TYPE_LABELS } from '../labels';
import type { ShopProduct } from '../server/catalog.service';
import { ProductCover } from './product-cover';

export function StorefrontFeaturedCard({ product }: { product: ShopProduct }) {
  const primaryTrack = product.tracks[0];

  return (
    <article className="group flex min-w-0 flex-col">
      <Link
        href={`/products/${product.slug}`}
        className="bg-bg-sunken relative mb-4 block aspect-[4/3] overflow-hidden rounded-2xl"
        aria-label={product.title}
      >
        {product.thumbnailUrl ? (
          <Image
            src={product.thumbnailUrl}
            alt=""
            fill
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
            className="object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <ProductCover
            slug={product.slug}
            title={product.title}
            type={product.type}
            colourToken={primaryTrack?.colourToken}
            className="transition-transform duration-500 group-hover:scale-105"
          />
        )}
        <span className="bg-bg-raised/95 text-fg absolute top-3 left-3 rounded-full px-3 py-1 text-[10px] font-bold tracking-[0.14em] uppercase shadow-sm">
          {product.isFree
            ? 'Free'
            : (PRODUCT_TYPE_LABELS[product.type] ?? product.type)}
        </span>
      </Link>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-fg-subtle mb-1 text-[10px] font-bold tracking-[0.14em] uppercase">
            {primaryTrack?.name ?? 'Infotech Skills'} ·{' '}
            {LEVEL_LABELS[product.level] ?? product.level}
          </p>
          <h3 className="font-display text-fg text-lg leading-tight font-bold">
            <Link
              href={`/products/${product.slug}`}
              className="hover:text-accent transition-colors"
            >
              {product.title}
            </Link>
          </h3>
        </div>
        <span className="text-fg shrink-0 text-sm font-bold">
          {product.priceLabel}
        </span>
      </div>

      <div className="mt-4">
        {product.isFree ? (
          <Link
            href={`/products/${product.slug}`}
            className="text-accent inline-flex items-center text-sm font-semibold hover:underline"
          >
            Get it free{' '}
            <span aria-hidden className="ml-1">
              →
            </span>
          </Link>
        ) : (
          <AddToCartButton
            item={{
              productId: product.id ?? product.slug,
              slug: product.slug,
              title: product.title,
              priceLabel: product.priceLabel,
              amountCents: product.price?.amountCents ?? null,
            }}
            size="sm"
            className="w-full"
          />
        )}
      </div>
    </article>
  );
}
