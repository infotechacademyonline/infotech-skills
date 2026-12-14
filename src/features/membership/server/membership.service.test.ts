/**
 * What these tests are actually for.
 *
 * `readMembership` looks trivial enough not to need them - it filters a
 * list and reduces it. The two things worth pinning are the two that a
 * reasonable person would get wrong when they next touch it: that the end
 * date is the LATEST and not the earliest, and that a null end date does
 * not win over a real one. Both produce a page that renders happily and
 * lies about when somebody loses access.
 */

import { describe, expect, it } from 'vitest';
import type { EntitlementRow } from '@/features/entitlements/server';
import { readMembership } from './membership.service';

function row(over: Partial<EntitlementRow> = {}): EntitlementRow {
  return {
    id: crypto.randomUUID(),
    productId: crypto.randomUUID(),
    productSlug: 'a-product',
    productTitle: 'A product',
    access: 'read_online',
    source: 'membership',
    endsAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...over,
  };
}

describe('readMembership', () => {
  it('reports no membership when every row was bought', () => {
    const view = readMembership([
      row({ source: 'purchase' }),
      row({ source: 'purchase' }),
    ]);

    expect(view.active).toBe(false);
    expect(view.productCount).toBe(0);
    expect(view.endsAt).toBeNull();
  });

  it('counts only the membership rows, not the bought ones', () => {
    const view = readMembership([
      row({ source: 'purchase' }),
      row({ source: 'membership' }),
      row({ source: 'manual' }),
    ]);

    expect(view.active).toBe(true);
    expect(view.productCount).toBe(1);
    expect(view.products).toHaveLength(1);
  });

  it('takes the LATEST end date, because that is when access is lost', () => {
    const view = readMembership([
      row({ endsAt: new Date('2027-03-01T00:00:00Z') }),
      row({ endsAt: new Date('2027-09-01T00:00:00Z') }),
      row({ endsAt: new Date('2027-06-01T00:00:00Z') }),
    ]);

    expect(view.endsAt).toEqual(new Date('2027-09-01T00:00:00Z'));
  });

  it('does not let a row with no end date erase a real one', () => {
    /*
     * The ordering matters: a reduce that starts from the first row's
     * endsAt, or that returns `row.endsAt` unconditionally, passes when the
     * null comes first and fails when it comes last. So the null is last.
     */
    const view = readMembership([
      row({ endsAt: new Date('2027-05-01T00:00:00Z') }),
      row({ endsAt: null }),
    ]);

    expect(view.endsAt).toEqual(new Date('2027-05-01T00:00:00Z'));
  });

  it('reports no end date when a membership genuinely has none', () => {
    const view = readMembership([row({ endsAt: null })]);

    expect(view.active).toBe(true);
    expect(view.endsAt).toBeNull();
  });

  it('carries the slug and title through for the dashboard', () => {
    const view = readMembership([
      row({ productSlug: 'cloud-security', productTitle: 'Cloud Security' }),
    ]);

    expect(view.products).toEqual([
      { slug: 'cloud-security', title: 'Cloud Security' },
    ]);
  });

  it('is empty, not broken, for somebody with nothing', () => {
    const view = readMembership([]);

    expect(view).toEqual({
      active: false,
      endsAt: null,
      productCount: 0,
      products: [],
    });
  });
});
