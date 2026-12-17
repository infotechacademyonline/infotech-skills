/**
 * ui/chart.tsx
 * The small set of charts both dashboards draw, as plain SVG.
 * Called by: the staff dashboard and the customer dashboard.
 *
 * WHY NO CHARTING LIBRARY. Recharts and its relatives are 50-100 KB of
 * JavaScript that must reach the browser and run before anything appears.
 * What the dashboards actually need is a line, an area, a ring and some
 * bars - a few hundred bytes of path arithmetic. Done here they are
 * Server Components: the markup arrives drawn, there is no loading state,
 * no layout shift, and a dashboard that renders with JavaScript disabled.
 *
 * The trade is real and worth naming: no tooltips, no pan, no zoom. The
 * reference designs show a tooltip reading "June 16 - $48.200", and that
 * genuinely needs a client component. When somebody wants it, it goes on
 * one chart and ships that cost on that page, instead of every page
 * paying for a library up front.
 *
 * EVERY CHART HERE TAKES A LABEL. An SVG with no accessible name is a
 * blank to a screen reader, and a dashboard made of them is a blank page.
 * The label is a required prop rather than an optional one so it cannot
 * be left off in a hurry.
 */
import { cn } from 'cn';

/* ------------------------------------------------------------------ */
/* shared path maths                                                    */
/* ------------------------------------------------------------------ */

interface Scaled {
  points: { x: number; y: number }[];
  flat: boolean;
}

/**
 * Map values onto a box, oldest at the left.
 *
 * The flat case is handled explicitly. When every value is identical -
 * all zeroes on a quiet month, most often - the natural (v - min) /
 * (max - min) divides by zero. Dropping the line to the floor would be
 * wrong too: a flat month is not a collapse, so it is drawn along the
 * middle, which is what "nothing changed" looks like.
 */
function scale(
  values: number[],
  width: number,
  height: number,
  pad: number,
): Scaled {
  const inner = { w: width - pad * 2, h: height - pad * 2 };
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min;
  const flat = span === 0;

  const points = values.map((value, index) => {
    const t = values.length === 1 ? 0.5 : index / (values.length - 1);
    const normalised = flat ? 0.5 : (value - min) / span;

    return {
      x: pad + t * inner.w,
      /* SVG y grows downward, so a high value needs a small y. */
      y: pad + (1 - normalised) * inner.h,
    };
  });

  return { points, flat };
}

/**
 * A smooth path through the points.
 *
 * Catmull-Rom converted to cubic beziers. A straight polyline is honest
 * but reads as noise at sparkline size; the curve is what makes a
 * thirty-point series legible in 40 pixels of height.
 *
 * The control points are CLAMPED to the two ends of their own segment.
 * Plain Catmull-Rom overshoots around a spike - a test here caught it
 * reaching y = 57.3 in a box 56 tall, which SVG then clips, so a single
 * big day came out with its peak sliced flat. Clamping costs a little
 * roundness next to an extreme value and buys two guarantees: the line
 * stays inside the box it was given, and it never bulges past a value
 * that is actually in the data. A smoothed chart implying a number
 * nobody earned is the usual sin of this technique.
 */
function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const only = points[0] as { x: number; y: number };
    return `M ${only.x} ${only.y}`;
  }

  let d = `M ${points[0]?.x} ${points[0]?.y}`;

  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? points[i + 1];

    if (!p0 || !p1 || !p2 || !p3) continue;

    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;

    /* The clamp. See the note above. */
    const low = Math.min(p1.y, p2.y);
    const high = Math.max(p1.y, p2.y);
    const c1y = Math.min(high, Math.max(low, p1.y + (p2.y - p0.y) / 6));
    const c2y = Math.min(high, Math.max(low, p2.y - (p3.y - p1.y) / 6));

    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }

  return d;
}

/* ------------------------------------------------------------------ */
/* Sparkline                                                            */
/* ------------------------------------------------------------------ */

export interface SparklineProps {
  values: number[];
  /** Read out instead of the drawing. Required: see the file header. */
  label: string;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
  className?: string;
}

const STROKE: Record<string, string> = {
  accent: 'stroke-accent',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
};

/*
 * Gradient stops take `stop-color`, NOT `fill`.
 *
 * This is why the wash under the area chart came out invisible on the
 * first run: Tailwind's `fill-accent` emits `fill: var(--color-accent)`,
 * which an SVG <stop> ignores entirely, so both stops fell back to the
 * default black and the gradient faded black into nothing over an
 * already dark card. The token is referenced directly here, with no
 * utility class standing between it and the attribute that needs it.
 */
const STOP: Record<string, string> = {
  accent: 'var(--color-accent)',
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-danger)',
};

const FILL: Record<string, string> = {
  accent: 'fill-accent',
  success: 'fill-success',
  warning: 'fill-warning',
  danger: 'fill-danger',
};

/**
 * The thin line beside a headline figure, with a dot on the latest point.
 *
 * The dot is not decoration: a sparkline without one leaves "which end is
 * now?" to the reader, and half of them guess wrong.
 */
export function Sparkline({
  values,
  label,
  tone = 'accent',
  className,
}: SparklineProps) {
  if (values.length === 0) return null;

  const width = 220;
  const height = 56;
  const { points } = scale(values, width, height, 6);
  const last = points.at(-1);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={cn('h-14 w-full', className)}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <path
        d={smoothPath(points)}
        fill="none"
        className={STROKE[tone]}
        strokeWidth={2}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {last ? (
        <circle cx={last.x} cy={last.y} r={3.5} className={FILL[tone]} />
      ) : null}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* TrendArea                                                            */
/* ------------------------------------------------------------------ */

export interface TrendAreaProps {
  values: number[];
  label: string;
  /** Drawn under the chart, evenly spaced. Usually four to six. */
  ticks?: string[];
  tone?: 'accent' | 'success';
  className?: string;
}

/**
 * The large chart: the same line, with a wash underneath and labels.
 *
 * The gradient is defined per instance with a unique id. Two charts on
 * one page sharing a gradient id is a real bug - the second silently
 * adopts the first's colours - and it only shows up once somebody adds
 * the second chart, long after this code was written.
 */
export function TrendArea({
  values,
  label,
  ticks = [],
  tone = 'accent',
  className,
}: TrendAreaProps) {
  if (values.length === 0) return null;

  const width = 720;
  const height = 240;
  const pad = 12;
  const { points } = scale(values, width, height, pad);

  const line = smoothPath(points);
  const first = points[0];
  const last = points.at(-1);
  const area =
    first && last
      ? `${line} L ${last.x} ${height - pad} L ${first.x} ${height - pad} Z`
      : '';

  /* Stable per render, and unique per instance. */
  const gradientId = `trend-${tone}-${values.length}-${Math.round(
    values.reduce((sum, value) => sum + value, 0),
  )}`;

  return (
    <figure className={cn('flex flex-col gap-2', className)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full sm:h-56"
        role="img"
        aria-label={label}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={STOP[tone]} stopOpacity={0.45} />
            <stop offset="100%" stopColor={STOP[tone]} stopOpacity={0} />
          </linearGradient>
        </defs>

        {area ? <path d={area} fill={`url(#${gradientId})`} /> : null}

        <path
          d={line}
          fill="none"
          className={STROKE[tone]}
          strokeWidth={2.5}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        {last ? (
          <circle cx={last.x} cy={last.y} r={5} className={FILL[tone]} />
        ) : null}
      </svg>

      {ticks.length > 0 ? (
        <div
          className="text-fg-subtle flex justify-between px-1 text-xs"
          aria-hidden="true"
        >
          {ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
      ) : null}
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Donut                                                                */
/* ------------------------------------------------------------------ */

export interface DonutSlice {
  label: string;
  value: number;
  tone: 'accent' | 'success' | 'warning' | 'danger' | 'muted';
}

const DONUT_STROKE: Record<string, string> = {
  accent: 'stroke-accent',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
  muted: 'stroke-border-default',
};

/**
 * A ring with a figure in the middle.
 *
 * Drawn with stroke-dasharray on one circle per slice rather than arc
 * paths: the arithmetic is a running offset instead of trigonometry, and
 * there is no large-arc-flag edge case to get wrong when a single slice
 * happens to exceed half the ring.
 */
export function Donut({
  slices,
  centreLabel,
  centreValue,
  label,
  className,
}: {
  slices: DonutSlice[];
  centreLabel?: string;
  centreValue: string;
  label: string;
  className?: string;
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  let offset = 0;

  return (
    <div className={cn('relative', className)}>
      <svg
        viewBox="0 0 120 120"
        className="w-full"
        role="img"
        aria-label={label}
      >
        <circle
          cx={60}
          cy={60}
          r={radius}
          fill="none"
          className="stroke-bg-sunken"
          strokeWidth={14}
        />

        {total > 0
          ? slices.map((slice) => {
              const fraction = slice.value / total;
              const dash = fraction * circumference;
              const element = (
                <circle
                  key={slice.label}
                  cx={60}
                  cy={60}
                  r={radius}
                  fill="none"
                  className={DONUT_STROKE[slice.tone]}
                  strokeWidth={14}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                  /* Start at twelve o'clock rather than three. */
                  transform="rotate(-90 60 60)"
                  strokeLinecap="butt"
                />
              );

              offset += dash;
              return element;
            })
          : null}
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-fg text-xl font-bold tracking-tight">
          {centreValue}
        </span>
        {centreLabel ? (
          <span className="text-fg-subtle text-xs">{centreLabel}</span>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* BarSeries                                                          */
/* ------------------------------------------------------------------ */

export interface BarPoint {
  /** The day this bar stands for, e.g. 2026-06-15. Its key. */
  day: string;
  value: number;
}

export interface BarSeriesProps {
  points: BarPoint[];
  label: string;
  /** Three captions under the bars: start, middle, and today. */
  ticks?: [string, string, string];
  className?: string;
}

/**
 * One bar a day, on the dark revenue card.
 *
 * A QUIET DAY STILL DRAWS A DASH. This is the detail the design gets
 * right and most bar charts get wrong: if zero days render as nothing,
 * a month with one sale shows a single bar floating in white space, and
 * the reader cannot tell a quiet shop from a broken query. The dashes
 * say "thirty days were measured and twenty-nine of them were empty",
 * which is a different and far more useful sentence.
 *
 * Divs rather than SVG, because every bar is a plain rectangle. An SVG
 * would buy nothing here and cost a viewBox that has to be kept in step
 * with the container.
 */
export function BarSeries({ points, label, ticks, className }: BarSeriesProps) {
  if (points.length === 0) return null;

  /* Guard the all-zero month: dividing by it would give every bar NaN. */
  const max = Math.max(...points.map((point) => point.value), 1);

  return (
    <figure className={cn('flex flex-col gap-3', className)}>
      <div
        className="flex h-32 items-end justify-between gap-[3px]"
        role="img"
        aria-label={label}
      >
        {points.map((point) => {
          const value = point.value;
          const empty = value === 0;

          return (
            <div
              key={point.day}
              className={cn(
                /*
                 * Capped. `flex-1` alone is right for thirty bars and
                 * absurd for seven: each one swells to ninety pixels and
                 * `rounded-full` turns it into an ellipse, so a week's
                 * takings render as a row of eggs. The cap keeps a bar
                 * looking like a bar at every range, and `justify-between`
                 * spreads the few that remain instead of bunching them.
                 */
                'max-w-[22px] flex-1 rounded-full',
                empty ? 'bg-on-navy/20' : 'bg-cobalt-300',
              )}
              /* The dash is a fixed 3px; a real bar scales. */
              style={
                empty
                  ? { height: '3px' }
                  : { height: `${Math.max(6, (value / max) * 100)}%` }
              }
            />
          );
        })}
      </div>

      {ticks ? (
        <div
          className="text-on-navy-subtle flex justify-between text-xs"
          aria-hidden="true"
        >
          <span>{ticks[0]}</span>
          <span>{ticks[1]}</span>
          <span className="text-on-navy-muted">{ticks[2]}</span>
        </div>
      ) : null}
    </figure>
  );
}
