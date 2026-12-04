/**
 * card.tsx
 * A raised surface with a border. The visual container for almost everything.
 * Called by: ProductCard, track tiles, empty states, the product page.
 *
 * It is deliberately thin — a div with tokens — because the moment a Card
 * starts accepting `title`, `footer` and `actions` props it becomes a small
 * framework that every page has to fight. Composition instead: pass
 * children.
 */
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Lifts the card on hover. Only for cards that are themselves a link. */
  interactive?: boolean;
}

export function Card({ interactive = false, className, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'border-border-default bg-bg-raised rounded-md border shadow-sm',
        interactive &&
          'hover:border-border-strong transition-shadow duration-200 hover:shadow-md',
        className,
      )}
      {...props}
    />
  );
}
