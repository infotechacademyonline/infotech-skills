/**
 * price-tag.tsx
 * Displays a price. One component, so every price in the shop looks alike.
 * Called by: ProductCard, the product page.
 *
 * It takes the already-formatted `priceLabel` from the service rather than a
 * number, which is the whole point of the money work in step 0.5: formatting
 * happens once, where the currency is known, and no component is ever
 * tempted to divide by 100.
 *
 * `membersIncluded` is shown as a second line, not a replacement. A shopper
 * deciding between buying once and subscribing needs both numbers at the
 * same time; showing only "included with membership" hides the price from
 * people who do not want a membership.
 */
import { cn } from '@/lib/cn';

export interface PriceTagProps {
  /** Pre-formatted, e.g. "$29.00" or "Free". */
  priceLabel: string;
  isFree: boolean;
  membersIncluded?: boolean;
  size?: 'md' | 'lg';
  className?: string;
}

export function PriceTag({
  priceLabel,
  isFree,
  membersIncluded = false,
  size = 'md',
  className,
}: PriceTagProps) {
  return (
    <div className={cn('flex flex-col gap-0.5', className)}>
      <span
        className={cn(
          'font-semibold tabular-nums',
          /*
           * tabular-nums makes every digit the same width, so a column of
           * prices lines up and nothing shifts when $9.00 becomes $29.00.
           */
          size === 'lg' ? 'text-3xl' : 'text-lg',
          isFree ? 'text-success' : 'text-fg',
        )}
      >
        {priceLabel}
      </span>
      {membersIncluded && (
        <span className="text-member text-xs font-medium">
          Included with membership
        </span>
      )}
    </div>
  );
}
