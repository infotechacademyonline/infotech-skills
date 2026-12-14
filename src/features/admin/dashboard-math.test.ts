/**
 * dashboard-math.test.ts
 * Every case the staff dashboard's arithmetic can land in, including the
 * ones a real database produces rarely and at the worst moment.
 */
import { describe, expect, it } from 'vitest';
import { attentionItems, compare } from './dashboard-math';

describe('compare - this period against the last', () => {
  it('reports a rise with its percentage', () => {
    expect(compare(150, 100)).toEqual({ direction: 'up', percent: 50 });
  });

  it('reports a fall as a negative percentage', () => {
    expect(compare(50, 100)).toEqual({ direction: 'down', percent: -50 });
  });

  it('calls an unchanged figure flat, not a rise', () => {
    expect(compare(100, 100)).toEqual({ direction: 'flat', percent: 0 });
  });

  /*
   * The opening scene. A shop in its first month has a previous period of
   * zero, and every naive version of this divides by it and prints
   * Infinity% on the page somebody is looking at for the first time.
   */
  it('gives no percentage when there is nothing to compare against', () => {
    const t = compare(7, 0);
    expect(t.direction).toBe('up');
    expect(t.percent).toBeNull();
  });

  it('does not report 0% when both periods are empty', () => {
    /* "0% change" reads as a measurement. There was no measurement. */
    expect(compare(0, 0)).toEqual({ direction: 'flat', percent: null });
  });

  it('handles a drop to nothing as a real -100%', () => {
    expect(compare(0, 80)).toEqual({ direction: 'down', percent: -100 });
  });

  it('rounds to a whole number rather than showing noise', () => {
    /* 1 on 3 is 33.333...%, and a dashboard showing 33.33333% is a bug. */
    expect(compare(4, 3).percent).toBe(33);
  });
});

describe('attentionItems - what a human should look at', () => {
  const quiet = {
    stalePending: 0,
    failedPayments: 0,
    refunds: 0,
    publishedWithoutFile: 0,
  };

  it('says nothing at all when nothing is wrong', () => {
    /*
     * The strongest assertion here. A panel that always renders four rows
     * of "0" is one people stop reading, and then it is worthless on the
     * morning it matters.
     */
    expect(attentionItems(quiet)).toEqual([]);
  });

  it('leaves out the categories that are at zero', () => {
    const items = attentionItems({ ...quiet, refunds: 2 });
    expect(items).toHaveLength(1);
    expect(items[0]?.key).toBe('refunds');
  });

  it('puts an unsellable product above everything else', () => {
    /*
     * Fixed order, not sorted by count: nine abandoned baskets are a
     * normal Tuesday, one paid-for product with no file is somebody who
     * has been charged and cannot download. Sorting by size buries it.
     */
    const items = attentionItems({
      ...quiet,
      stalePending: 9,
      publishedWithoutFile: 1,
    });
    expect(items.map((i) => i.key)).toEqual([
      'published-without-file',
      'stale-pending',
    ]);
  });

  it('ranks a failed payment above a refund', () => {
    const items = attentionItems({ ...quiet, refunds: 5, failedPayments: 1 });
    expect(items.map((i) => i.key)).toEqual(['failed-payments', 'refunds']);
  });

  it('marks money problems louder than untidiness', () => {
    const items = attentionItems({
      ...quiet,
      failedPayments: 1,
      stalePending: 1,
    });
    const tones = Object.fromEntries(items.map((i) => [i.key, i.tone]));
    expect(tones['failed-payments']).toBe('warn');
    expect(tones['stale-pending']).toBe('info');
  });

  it('gives every item somewhere to go', () => {
    /* A count with no link is a dead end: it tells you to act and then
       makes you go and find the page yourself. */
    const items = attentionItems({
      stalePending: 1,
      failedPayments: 1,
      refunds: 1,
      publishedWithoutFile: 1,
    });
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item.href).toMatch(/^\/admin\//);
    }
  });
});
