/**
 * meter.test.tsx
 * The two bars on the dashboard.
 *
 * Both divide by a total, so both have an empty-catalogue case that
 * produces NaN in a width and silently draws nothing. That is the case
 * worth testing: a shop on its first day is exactly when somebody is
 * looking at this page.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SegmentedBar, SplitBar, segmentTone } from './meter';

function widths(container: HTMLElement): string[] {
  return [...container.querySelectorAll('div[style]')].map(
    (node) => (node as HTMLElement).style.width,
  );
}

describe('SegmentedBar', () => {
  it('divides the bar in proportion to the segments', () => {
    const { container } = render(
      <SegmentedBar
        label="mix"
        segments={[
          { key: 'a', label: 'A', value: 3 },
          { key: 'b', label: 'B', value: 1 },
        ]}
      />,
    );

    expect(widths(container)).toEqual(['75%', '25%']);
  });

  it('takes shares of the segments, not of some outside total', () => {
    /*
     * A product can sit in two tracks, so the counts can add up to more
     * than the number of products. Dividing by the product count would
     * overflow the bar and print percentages summing past 100.
     */
    const { container } = render(
      <SegmentedBar
        label="mix"
        segments={[
          { key: 'a', label: 'A', value: 5 },
          { key: 'b', label: 'B', value: 5 },
        ]}
      />,
    );

    const total = widths(container)
      .map((width) => Number.parseFloat(width))
      .reduce((sum, value) => sum + value, 0);

    expect(total).toBeCloseTo(100, 5);
  });

  it('draws nothing, rather than NaN, on an empty catalogue', () => {
    const { container } = render(
      <SegmentedBar
        label="empty"
        segments={[{ key: 'a', label: 'A', value: 0 }]}
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it('carries a label, because a coloured stripe is not self-explanatory', () => {
    const { container } = render(
      <SegmentedBar
        label="Cybersecurity: 3"
        segments={[{ key: 'a', label: 'A', value: 3 }]}
      />,
    );

    expect(
      container.querySelector('[role="img"]')?.getAttribute('aria-label'),
    ).toBe('Cybersecurity: 3');
  });
});

describe('segmentTone', () => {
  it('gives one position one colour, so bar and legend agree', () => {
    expect(segmentTone(0)).toBe(segmentTone(0));
    expect(segmentTone(0)).not.toBe(segmentTone(1));
  });

  it('wraps round rather than running off the end of the palette', () => {
    expect(segmentTone(99)).toBeTruthy();
    expect(segmentTone(6)).toBe(segmentTone(0));
  });
});

describe('SplitBar', () => {
  it('fills the share that is done', () => {
    const { container } = render(
      <SplitBar done={3} total={12} label="3 of 12" />,
    );

    expect(widths(container)[0]).toBe('25%');
  });

  it('survives a total of zero', () => {
    const { container } = render(<SplitBar done={0} total={0} label="none" />);

    expect(container.innerHTML).not.toMatch(/NaN/);
  });

  it('never overflows when done exceeds the total', () => {
    /* Defensive: two queries read at slightly different moments. */
    const { container } = render(<SplitBar done={9} total={4} label="odd" />);

    const width = Number.parseFloat(widths(container)[0] ?? '0');
    expect(width).toBeLessThanOrEqual(100);
  });

  it('hatches the shortfall, and drops it once everything is done', () => {
    const short = render(<SplitBar done={1} total={4} label="1 of 4" />);
    const complete = render(<SplitBar done={4} total={4} label="4 of 4" />);

    /*
     * The stripes are the point: a plain grey remainder reads as "the
     * rest of the bar", the hatching reads as "this part is wrong".
     */
    expect(short.container.innerHTML).toContain('repeating-linear-gradient');
    expect(complete.container.innerHTML).not.toContain(
      'repeating-linear-gradient',
    );
  });
});
