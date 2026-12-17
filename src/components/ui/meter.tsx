/**
 * ui/meter.tsx
 * Two horizontal bars: one split into named parts, one showing progress
 * towards a whole.
 * Called by: the staff dashboard's "Catalogue mix" and "On sale" cards.
 *
 * Both are deliberately not charts. They carry no axis and no scale, and
 * they sit directly above the same numbers written out in words. The bar
 * is there to be glanced at; the figures underneath are what anybody
 * acts on. That is why neither takes a `values` array alone - each wants
 * labels, because a coloured stripe nobody can name is decoration.
 */
import { cn } from 'cn';

/* ------------------------------------------------------------------ */
/* SegmentedBar                                                        */
/* ------------------------------------------------------------------ */

export interface Segment {
  key: string;
  label: string;
  value: number;
}

/*
 * Six colours, in a fixed order, drawn from the brand's own range.
 *
 * Assigned by position rather than derived from the label, so the
 * catalogue's largest track is always the strongest blue and the order
 * on the bar matches the order in the legend beneath it. Deriving a
 * colour from a track name would reshuffle the whole chart the day
 * somebody renames one.
 */
const SEGMENT_TONES = [
  'bg-accent',
  'bg-cobalt-400',
  'bg-navy-900',
  'bg-cobalt-300',
  'bg-accent/50',
  'bg-border-strong',
] as const;

export function segmentTone(index: number): string {
  return SEGMENT_TONES[index % SEGMENT_TONES.length] as string;
}

/**
 * One bar divided in proportion to the segments.
 *
 * Shares are of the SUM OF THE SEGMENTS, not of some outside total, and
 * the distinction matters here: a product may sit in two tracks, so the
 * track counts can add up to more than the number of products. Drawing
 * them as shares of the product count would produce a bar that overflows
 * its own container and a set of percentages adding to 118%.
 */
export function SegmentedBar({
  segments,
  label,
  className,
}: {
  segments: Segment[];
  label: string;
  className?: string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);

  if (total === 0) return null;

  return (
    <div
      className={cn('flex h-2.5 gap-1 overflow-hidden', className)}
      role="img"
      aria-label={label}
    >
      {segments.map((segment, index) => (
        <div
          key={segment.key}
          className={cn('rounded-full', segmentTone(index))}
          style={{ width: `${(segment.value / total) * 100}%` }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* SplitBar                                                            */
/* ------------------------------------------------------------------ */

/**
 * Progress towards a whole, with the shortfall hatched rather than blank.
 *
 * The hatching is the point. A plain grey remainder reads as "the rest of
 * the bar"; the stripes read as "this part is wrong", which is what
 * three files out of nineteen actually means. It is the same information
 * either way - the difference is whether anyone looks twice.
 *
 * Drawn with a CSS gradient rather than an SVG pattern so it needs no id
 * and cannot collide with a second one on the same page.
 */
export function SplitBar({
  done,
  total,
  label,
  className,
}: {
  done: number;
  total: number;
  label: string;
  className?: string;
}) {
  /* An empty catalogue would divide by zero here. */
  const share = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;

  return (
    <div
      className={cn(
        'bg-bg-sunken flex h-2 overflow-hidden rounded-full',
        className,
      )}
      role="img"
      aria-label={label}
    >
      {share > 0 ? (
        <div
          className="bg-success rounded-full"
          style={{ width: `${share * 100}%` }}
        />
      ) : null}

      {share < 1 ? (
        <div
          className="flex-1"
          style={{
            backgroundImage:
              'repeating-linear-gradient(45deg, var(--color-danger) 0 2px, transparent 2px 6px)',
            opacity: 0.45,
          }}
        />
      ) : null}
    </div>
  );
}
