/**
 * ui/stat.tsx
 * One headline number, with an optional comparison against the period
 * before it. Used by both dashboards so a figure means the same thing and
 * looks the same wherever a person sees it.
 *
 * This started as a private helper inside the customer account page. It
 * moved here the moment the staff dashboard needed the same thing: two
 * copies of "a big number in a card" drift within a release, and then the
 * same quantity is set in two sizes on two pages and the place looks
 * assembled rather than designed.
 */

import { cn } from 'cn';
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { Card } from '@/components/ui/card';

export interface StatTrend {
  direction: 'up' | 'down' | 'flat';
  /** Null when there is no earlier figure to compare against. */
  percent: number | null;
  /** What the comparison is against, e.g. "the 30 days before". */
  label: string;
  /**
   * Whether a rise is good news. False for things like refunds, where up
   * is the direction you do not want.
   *
   * Without this the component would colour every rise green, and a
   * dashboard that congratulates you on a jump in failed payments is
   * worse than one with no colour at all.
   */
  upIsGood?: boolean;
}

export function Stat({
  label,
  value,
  hint,
  trend,
  chart,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
  trend?: StatTrend | undefined;
  /**
   * An optional sparkline, shown beside the figure on wide cards.
   *
   * A slot rather than a `values: number[]` prop, so this component
   * stays ignorant of charts. Taking the numbers would mean deciding
   * here which chart suits them, and then every new chart shape is a
   * new branch inside a component whose job is one number.
   */
  chart?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col p-5">
      <p className="text-fg-subtle text-xs font-medium tracking-wide uppercase">
        {label}
      </p>
      <p className="text-fg mt-1 text-2xl font-bold tracking-tight">{value}</p>

      {trend ? <TrendLine trend={trend} /> : null}

      {hint ? <p className="text-fg-muted mt-1 text-xs">{hint}</p> : null}

      {/*
       * UNDERNEATH, full width - not beside the figure.
       *
       * Beside was tried first and looked fine in isolation. On the real
       * dashboard, four of these share a row next to a sidebar, which
       * leaves each card about 130px; the chart took 112 of them and the
       * trend wrapped straight through it. A sparkline is support for the
       * number above it, so it gets the leftovers of the card's height
       * rather than competing for its width.
       *
       * `mt-auto` pins it to the bottom, so cards in a row line their
       * charts up even when one has a hint and another does not.
       */}
      {chart ? <div className="mt-auto pt-3">{chart}</div> : null}
    </Card>
  );
}

function TrendLine({ trend }: { trend: StatTrend }) {
  const { direction, percent, label, upIsGood = true } = trend;

  /*
   * No percentage means no basis for one - a first month, where the
   * previous period is zero. Saying so is more use than "+100%", which
   * is arithmetic performed on nothing.
   */
  if (percent === null) {
    return (
      <p className="text-fg-subtle mt-1 flex items-center gap-1 text-xs">
        <ArrowRight className="size-3" aria-hidden="true" />
        No figure for {label}
      </p>
    );
  }

  const Icon =
    direction === 'up'
      ? ArrowUpRight
      : direction === 'down'
        ? ArrowDownRight
        : ArrowRight;

  const good = direction === 'flat' ? null : (direction === 'up') === upIsGood;

  return (
    <p
      className={cn(
        'mt-1 flex items-center gap-1 text-xs',
        good === null && 'text-fg-subtle',
        good === true && 'text-success',
        good === false && 'text-warning',
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {/* The sign is already carried by the arrow and the colour, so the
          number itself is shown unsigned to avoid "--12%". */}
      {Math.abs(percent)}% on {label}
    </p>
  );
}
