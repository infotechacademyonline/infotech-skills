/**
 * products/page.test.tsx
 * The catalogue list, and the one warning it must never swallow.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const list = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));
vi.mock('@/features/admin/server', () => ({
  adminProducts: () => ({ list: () => list() }),
}));

import ProductsPage from './page';

const PRODUCT = {
  id: 'prod-1',
  slug: 'trace-incident-investigation',
  title: 'Trace an Incident',
  status: 'published',
  isFree: false,
  amountCents: 4900,
  currency: 'USD',
  versionCount: 2,
  hasCurrentVersion: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue({
    id: 's1',
    email: 's@t.test',
    role: 'support',
  });
  list.mockResolvedValue([PRODUCT]);
});

describe('the products list', () => {
  it('checks the role itself', async () => {
    render(await ProductsPage());

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('reads nothing when the guard refuses', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(ProductsPage()).rejects.toThrow();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows the price as money', async () => {
    render(await ProductsPage());

    expect(screen.getByText(/\$49\.00/)).toBeTruthy();
  });

  it('SHOUTS when something is on sale with nothing to deliver', async () => {
    list.mockResolvedValue([{ ...PRODUCT, hasCurrentVersion: false }]);

    render(await ProductsPage());

    /* The worst state the shop can be in. A customer pays and receives
       nothing, and the first anyone hears of it is their email. */
    expect(screen.getByText(/would get\s+nothing/i)).toBeTruthy();
  });

  it('does not shout about an unpublished product with no version', async () => {
    list.mockResolvedValue([
      { ...PRODUCT, status: 'draft', hasCurrentVersion: false },
    ]);

    render(await ProductsPage());

    /* A draft with no file is just work in progress, which is normal.
       Warning about it would train people to ignore the warning. */
    expect(screen.queryByText(/would get\s+nothing/i)).toBeNull();
  });

  it('says free rather than inventing a price', async () => {
    list.mockResolvedValue([
      { ...PRODUCT, isFree: true, amountCents: null, currency: null },
    ]);

    render(await ProductsPage());

    expect(screen.getByText('Free')).toBeTruthy();
  });

  it('admits when a paid product has no active price', async () => {
    list.mockResolvedValue([
      { ...PRODUCT, isFree: false, amountCents: null, currency: null },
    ]);

    render(await ProductsPage());

    expect(screen.getByText('No active price')).toBeTruthy();
  });
});
