/**
 * product-card.tsx
 * One workbook in the shop grid.
 * Called by: the /shop page.
 *
 * The clickable-card problem
 * --------------------------
 * A shopper expects the whole card to be clickable. The lazy way is
 * <div onClick={navigate}>, which gives you a card no keyboard can reach,
 * no screen reader announces as a link, and no one can open in a new tab.
 *
 * The lazy fix is to wrap everything in one <a>, which works but puts every
 * chip and badge inside the link, so a screen reader reads out
 * "link, Cybersecurity, Beginner, $29.00, Cloud Security Workbook".
 *
 * What this does instead: the title alone is the link, and an absolutely
 * positioned ::after on it covers the card. One link in the tab order,
 * announced with just the title, and the whole card is a click target.
 * `relative` on the card and `isolate` keep that overlay inside the card.
 */
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import type { ShopProduct } from '../server/catalog.service';
import { PriceTag } from './price-tag';
import { TrackChip } from './track-chip';

/** Database enum values are not display text. */
export const LEVEL_LABELS: Record<string, string> = {
  beginner: 'Beginner',
  beginner_intermediate: 'Beginner–Intermediate',
  intermediate: 'Intermediate',
  all_levels: 'All levels',
};

export function ProductCard({ product }: { product: ShopProduct }) {
  return (
    <Card
      interactive
      className="relative isolate flex h-full flex-col gap-4 p-5"
      /* h-full so every card in a grid row matches the tallest. */
    >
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

      <div className="flex flex-col gap-1.5">
        <h3 className="text-fg text-base font-semibold">
          <Link
            href={`/workbooks/${product.slug}`}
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
      </div>

      {/* mt-auto pins the footer to the bottom however tall the title runs. */}
      <div className="mt-auto flex items-end justify-between gap-3 pt-1">
        <PriceTag
          priceLabel={product.priceLabel}
          isFree={product.isFree}
          membersIncluded={product.membersIncluded}
        />
        <span className="text-fg-subtle text-xs">
          {LEVEL_LABELS[product.level] ?? product.level}
        </span>
      </div>
    </Card>
  );
}
