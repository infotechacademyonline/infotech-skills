/**
 * badge.tsx
 * Small status labels: "Free", "In your library", "Members".
 * Called by: ProductCard, the product page, later the library.
 *
 * Not to be confused with a track chip, which carries a per-track colour
 * and lives with the catalog feature. This one covers the fixed set of
 * meanings that exist regardless of the catalogue's contents.
 */

import { cn } from 'cn';
import type { HTMLAttributes } from 'react';

export type BadgeTone = 'neutral' | 'free' | 'success' | 'warning' | 'danger';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-bg-sunken text-fg-muted border-border-default',
  /*
   * Free is green rather than grey. It is the strongest thing the shop can
   * say to someone who has not bought anything yet, so it should not look
   * like a disabled label.
   */
  free: 'bg-success/10 text-success border-success/30',
  success: 'bg-success/10 text-success border-success/30',
  warning: 'bg-warning/10 text-warning border-warning/30',
  /*
   * Added for order status. A refunded or failed order is not "in
   * progress", and showing it amber alongside genuinely pending ones
   * means the one state a customer might need to act on looks like the
   * one that needs nothing. Three meanings need three colours.
   */
  danger: 'bg-danger/10 text-danger border-danger/30',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5',
        'text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
