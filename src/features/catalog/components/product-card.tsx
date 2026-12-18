/**
 * product-card.tsx
 * One product in the shop grid.
 * Called by: the /shop page and the home page.
 *
 * The clickable-card problem
 * --------------------------
 * A shopper expects the whole card to be clickable. The lazy way is
 * <div onClick={navigate}>, which gives a card no keyboard can reach, no
 * screen reader announces as a link, and nobody can open in a new tab.
 *
 * The lazy fix is to wrap everything in one <a>, which works but puts
 * every chip and badge inside the link, so a screen reader reads out
 * "link, Cybersecurity, Beginner, $29.00, Cloud Security Workbook".
 *
 * What this does instead: the title alone is the link, and an absolutely
 * positioned ::after on it covers the card. One link in the tab order,
 * announced with just the title, and the whole card is a click target.
 * `relative` on the card and `isolate` keep that overlay inside it.
 */

import { cn } from 'cn';
import Image from 'next/image';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { LEVEL_LABELS, PRODUCT_TYPE_LABELS } from '../labels';
import type { ShopProduct } from '../server/catalog.service';
import { PriceTag } from './price-tag';
import { ProductCover } from './product-cover';
import { TrackChip } from './track-chip';

export function ProductCard({
  product,
  showTypeBadge = true,
  showPrice = true,
}: {
  product: ShopProduct;
  showTypeBadge?: boolean;
  showPrice?: boolean;
}) {
  const primaryTrack = product.tracks[0];

  return (
    <article
      className={cn(
        'group relative isolate flex h-full flex-col overflow-hidden',
        'border-border-default bg-bg-raised rounded-lg border shadow-sm',
        'hover:border-border-strong transition-all duration-300 hover:-translate-y-1 hover:shadow-lg',
      )}
    >
      {/* 3:4 cover. aspect-* reserves the space before anything paints,
          so the grid never jumps as cards settle (CLS budget: under 0.1). */}
      <div className="bg-navy-900 relative aspect-[3/4] w-full overflow-hidden">
        {product.thumbnailUrl ? (
          <Image
            src={product.thumbnailUrl}
            alt={`Thumbnail for ${product.title}`}
            fill
            sizes="(min-width: 1280px) 25vw, (min-width: 640px) 50vw, 100vw"
            className="object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <ProductCover
            slug={product.slug}
            title={product.title}
            colourToken={primaryTrack?.colourToken}
            type={product.type}
            className="transition-transform duration-500 group-hover:scale-105"
          />
        )}
        {showTypeBadge && (
          <Badge tone="neutral" className="absolute top-3 left-3 shadow-sm">
            {PRODUCT_TYPE_LABELS[product.type] ?? product.type}
          </Badge>
        )}
        {product.isFree && (
          <Badge tone="free" className="absolute top-3 right-3 shadow-sm">
            Free
          </Badge>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {product.tracks.map((track) => (
            <TrackChip
              key={track.id}
              name={track.name}
              colourToken={track.colourToken}
            />
          ))}
        </div>

        <h3 className="font-display text-fg text-base leading-snug font-bold">
          <Link
            href={`/products/${product.slug}`}
            className="after:absolute after:inset-0 after:content-['']"
          >
            {product.title}
          </Link>
        </h3>

        {product.subtitle && (
          <p className="isk-clamp-2 text-fg-muted text-sm">
            {product.subtitle}
          </p>
        )}

        {/* mt-auto pins the footer to the bottom however tall the title runs. */}
        <div className="border-border-default mt-auto flex items-end justify-between gap-3 border-t pt-4">
          {showPrice ? (
            <PriceTag
              priceLabel={product.priceLabel}
              isFree={product.isFree}
              membersIncluded={product.membersIncluded}
            />
          ) : (
            <span className="text-fg-muted text-sm font-semibold">
              View details
            </span>
          )}
          <span className="isk-eyebrow text-fg-subtle">
            {LEVEL_LABELS[product.level] ?? product.level}
          </span>
        </div>
      </div>
    </article>
  );
}
