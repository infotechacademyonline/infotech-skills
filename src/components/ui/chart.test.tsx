/**
 * chart.test.tsx
 * The hand-rolled SVG charts.
 *
 * The arithmetic in chart.tsx is the kind that works on the happy path
 * and produces garbage at the edges: an empty series, a month of
 * identical values, a single point, a total of zero. Each of those has a
 * natural implementation that divides by zero or emits `NaN` into a path
 * attribute - and `NaN` in SVG does not throw, it silently draws nothing.
 * A chart that quietly disappears is worse than one that crashes, so
 * these tests assert on the numbers in the markup.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BarSeries, Donut, Sparkline, TrendArea } from './chart';

/** Every coordinate the SVG actually contains. */
function pathOf(container: HTMLElement): string {
  return container.querySelector('path')?.getAttribute('d') ?? '';
}

describe('Sparkline', () => {
  it('draws nothing at all when there is no data', () => {
    const { container } = render(<Sparkline values={[]} label="empty" />);

    /*
     * Null rather than an empty 220x56 box. An empty box still takes its
     * space in the layout, leaving a hole beside the figure that looks
     * like a chart which failed to load.
     */
    expect(container.firstChild).toBeNull();
  });

  it('never emits NaN, the failure that draws an invisible chart', () => {
    for (const values of [[0], [5], [0, 0, 0], [7, 7, 7, 7], [1, 2, 3]]) {
      const { container } = render(<Sparkline values={values} label="probe" />);

      expect(pathOf(container), `values ${JSON.stringify(values)}`).not.toMatch(
        /NaN|Infinity|undefined/,
      );
      expect(pathOf(container)).not.toBe('');
    }
  });

  it('draws a flat month along the middle, not along the floor', () => {
    const { container } = render(
      <Sparkline values={[4, 4, 4, 4, 4]} label="flat" />,
    );

    /*
     * Thirty identical days is the most common real series this shop will
     * have - thirty zeroes. Pinned to the bottom it reads as a collapse;
     * the middle reads as "nothing changed", which is what happened.
     */
    const ys = [...pathOf(container).matchAll(/[\d.]+ ([\d.]+)/g)].map((m) =>
      Number(m[1]),
    );

    expect(ys.length).toBeGreaterThan(0);
    for (const y of ys) {
      /* Height 56, padding 6: the middle is 28. */
      expect(y).toBeCloseTo(28, 1);
    }
  });

  it('puts the dot on the latest point, at the right-hand edge', () => {
    const { container } = render(<Sparkline values={[1, 9, 3]} label="dot" />);
    const dot = container.querySelector('circle');

    /* Width 220, padding 6, so the last point sits at 214. */
    expect(Number(dot?.getAttribute('cx'))).toBeCloseTo(214, 1);
  });

  it('carries the label, because an unnamed chart is a blank', () => {
    render(<Sparkline values={[1, 2]} label="Daily takings" />);

    expect(screen.getByRole('img', { name: 'Daily takings' })).toBeTruthy();
  });

  it('keeps the curve inside the box it was given', () => {
    /* A spike. The usual smoothing bug overshoots past the top edge. */
    const { container } = render(
      <Sparkline values={[0, 0, 100, 0, 0]} label="spike" />,
    );

    const ys = [...pathOf(container).matchAll(/[\d.-]+ ([\d.-]+)/g)].map((m) =>
      Number(m[1]),
    );

    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(56);
    }
  });
});

describe('TrendArea', () => {
  it('closes the filled shape back down to the baseline', () => {
    const { container } = render(<TrendArea values={[1, 5, 2]} label="area" />);

    /* The wash is the first path: line, down, across, close. */
    expect(pathOf(container)).toMatch(/Z$/);
    expect(pathOf(container)).not.toMatch(/NaN/);
  });

  it('gives each instance its own gradient id', () => {
    /*
     * Two charts sharing a gradient id is a real bug with a confusing
     * symptom: the second silently adopts the first's colours, and only
     * on the page where somebody put them side by side.
     */
    const { container } = render(
      <>
        <TrendArea values={[1, 2, 3]} label="one" tone="accent" />
        <TrendArea values={[9, 9, 9]} label="two" tone="success" />
      </>,
    );

    const ids = [...container.querySelectorAll('linearGradient')].map((node) =>
      node.getAttribute('id'),
    );

    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it('shows the axis labels it is given', () => {
    render(
      <TrendArea values={[1, 2]} label="ticked" ticks={['17 May', '15 Jun']} />,
    );

    expect(screen.getByText('17 May')).toBeTruthy();
    expect(screen.getByText('15 Jun')).toBeTruthy();
  });
});

describe('Donut', () => {
  it('survives a total of zero', () => {
    /*
     * An empty catalogue. The fraction is value/total, so this is the
     * division by zero that fills every stroke-dasharray with NaN.
     */
    const { container } = render(
      <Donut
        label="empty"
        centreValue="0"
        slices={[
          { label: 'Published', value: 0, tone: 'accent' },
          { label: 'Draft', value: 0, tone: 'muted' },
        ]}
      />,
    );

    expect(container.innerHTML).not.toMatch(/NaN/);
    /* The grey track remains, so the ring is still a ring. */
    expect(container.querySelectorAll('circle')).toHaveLength(1);
  });

  it('divides the ring in proportion and leaves no gap', () => {
    const { container } = render(
      <Donut
        label="split"
        centreValue="4"
        slices={[
          { label: 'Published', value: 3, tone: 'accent' },
          { label: 'Draft', value: 1, tone: 'muted' },
        ]}
      />,
    );

    const circumference = 2 * Math.PI * 42;
    const dashes = [...container.querySelectorAll('circle')]
      .map((node) => node.getAttribute('stroke-dasharray'))
      .filter((value): value is string => Boolean(value))
      .map((value) => Number(value.split(' ')[0]));

    expect(dashes[0]).toBeCloseTo(circumference * 0.75, 1);
    expect(dashes[1]).toBeCloseTo(circumference * 0.25, 1);

    /* The slices add up to the whole ring: no sliver of track showing. */
    expect(dashes.reduce((sum, d) => sum + d, 0)).toBeCloseTo(circumference, 1);
  });

  it('shows the figure in the middle', () => {
    render(
      <Donut
        label="centre"
        centreValue="19"
        centreLabel="products"
        slices={[{ label: 'Published', value: 19, tone: 'accent' }]}
      />,
    );

    expect(screen.getByText('19')).toBeTruthy();
    expect(screen.getByText('products')).toBeTruthy();
  });
});

describe('BarSeries', () => {
  const day = (n: number) => `2026-06-${String(n).padStart(2, '0')}`;

  it('still draws a dash for a day with no sales', () => {
    /*
     * The whole reason this chart exists in preference to a line. If
     * zero days rendered as nothing, a month with one sale would show a
     * single bar in empty space, and a quiet shop would be
     * indistinguishable from a broken query.
     */
    const { container } = render(
      <BarSeries
        label="takings"
        points={[
          { day: day(1), value: 0 },
          { day: day(2), value: 500 },
          { day: day(3), value: 0 },
        ]}
      />,
    );

    const heights = [...container.querySelectorAll('[role="img"] > div')].map(
      (node) => (node as HTMLElement).style.height,
    );

    expect(heights[0]).toBe('3px');
    expect(heights[1]).toBe('100%');
    expect(heights[2]).toBe('3px');
  });

  it('does not divide by zero on a month with no sales at all', () => {
    const { container } = render(
      <BarSeries
        label="quiet"
        points={[
          { day: day(1), value: 0 },
          { day: day(2), value: 0 },
        ]}
      />,
    );

    expect(container.innerHTML).not.toMatch(/NaN/);
  });

  it('draws nothing when there is no series', () => {
    const { container } = render(<BarSeries label="none" points={[]} />);

    expect(container.firstChild).toBeNull();
  });

  it('shows the three captions it is given', () => {
    render(
      <BarSeries
        label="ticked"
        points={[{ day: day(1), value: 1 }]}
        ticks={['18 Nov', '2 Dec', 'Today · $19.00']}
      />,
    );

    expect(screen.getByText('18 Nov')).toBeTruthy();
    expect(screen.getByText('Today · $19.00')).toBeTruthy();
  });
});
