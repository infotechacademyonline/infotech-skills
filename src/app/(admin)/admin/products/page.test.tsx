/**
 * products/page.test.tsx
 * The catalogue list, and the one warning it must never swallow.
 *
 * The wording moved when the page was rebuilt to the design - the
 * sentence under each card became a badge in a File column - so these
 * assertions follow the MEANING rather than the old string. What may
 * never change is that a published workbook with no file is visibly
 * different from a healthy one, on this page, without clicking in.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const list = vi.fn();
const summary = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));
vi.mock('@/features/admin/server', () => ({
  adminProducts: () => ({ list: () => list(), summary: () => summary() }),
}));
/*
 * The table and the editor are client components that import the server
 * actions, and that module reaches the database config on import. In a
 * jsdom worker there is no such config, so the import alone fails the
 * suite before a single assertion runs. Stubbed: this file is about what
 * the page renders, not about what the buttons do.
 */
vi.mock('@/features/admin/actions', () => ({
  bulkUnpublishAction: vi.fn(),
  updateProductCommerceAction: vi.fn(),
}));

import ProductsPage from './page';

const PRODUCT = {
  id: 'prod-1',
  slug: 'trace-incident-investigation',
  type: 'pdf',
  title: 'Trace an Incident',
  status: 'published',
  level: 'intermediate',
  isFree: false,
  membersIncluded: true,
  downloadLimit: 5,
  includesAnswerSheet: false,
  thumbnailKey: null,
  amountCents: 4900,
  currency: 'USD',
  versionCount: 2,
  hasCurrentVersion: true,
  trackName: 'Cybersecurity',
};

const SUMMARY = {
  total: 1,
  onSale: 1,
  draft: 0,
  readyToDeliver: 1,
  missingFile: 0,
  minCents: 4900,
  maxCents: 4900,
  tracks: [{ slug: 'cybersecurity', name: 'Cybersecurity' }],
};

/** The page takes searchParams as a promise in this version of Next. */
function render_(params: Record<string, string> = {}) {
  return ProductsPage({ searchParams: Promise.resolve(params) });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue({
    id: 's1',
    email: 's@t.test',
    role: 'support',
  });
  list.mockResolvedValue([PRODUCT]);
  summary.mockResolvedValue(SUMMARY);
});

describe('the products list', () => {
  it('checks the role itself', async () => {
    render(await render_());

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('reads nothing when the guard refuses', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(render_()).rejects.toThrow();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows the price as money', async () => {
    render(await render_());

    expect(screen.getAllByText(/\$49\.00/).length).toBeGreaterThan(0);
  });

  it('SHOUTS when something is on sale with nothing to deliver', async () => {
    list.mockResolvedValue([{ ...PRODUCT, hasCurrentVersion: false }]);
    summary.mockResolvedValue({
      ...SUMMARY,
      readyToDeliver: 0,
      missingFile: 1,
    });

    render(await render_());

    /* The worst state the shop can be in. A customer pays and receives
       nothing, and the first anyone hears of it is their email. */
    expect(screen.getByText('Missing')).toBeTruthy();
    expect(screen.getByText('Missing a file')).toBeTruthy();
  });

  it('does not shout about an unpublished product with no version', async () => {
    list.mockResolvedValue([
      { ...PRODUCT, status: 'draft', hasCurrentVersion: false },
    ]);

    render(await render_());

    /* A draft with no file is just work in progress, which is normal.
       Warning about it would train people to ignore the warning. */
    expect(screen.queryByText('Missing')).toBeNull();
  });

  it('says free rather than inventing a price', async () => {
    list.mockResolvedValue([
      { ...PRODUCT, isFree: true, amountCents: null, currency: null },
    ]);

    render(await render_());

    expect(screen.getAllByText('Free').length).toBeGreaterThan(0);
  });

  it('admits when a paid product has no active price', async () => {
    list.mockResolvedValue([
      { ...PRODUCT, isFree: false, amountCents: null, currency: null },
    ]);

    render(await render_());

    expect(screen.getByText('No price')).toBeTruthy();
  });

  it('counts the pills from the whole shop, not from the filtered view', async () => {
    /*
     * The pill counts are the reason somebody clicks a pill. If picking
     * a track rewrote them, they would describe the filter rather than
     * the shop, and "Missing file 16" would drop to 2 for no reason the
     * person can see.
     */
    list.mockResolvedValue([
      PRODUCT,
      {
        ...PRODUCT,
        id: 'prod-2',
        slug: 'other',
        trackName: 'Career',
        hasCurrentVersion: false,
      },
    ]);

    render(await render_({ track: 'Cybersecurity' }));

    const missing = screen.getByRole('link', { name: /Missing file/ });
    expect(missing.textContent).toContain('1');
  });

  it('keeps the other filters when one of them changes', async () => {
    render(await render_({ view: 'missing', track: 'Cybersecurity' }));

    /* Losing the track filter on every pill click is the kind of thing
       that makes people stop using the filters at all. */
    const ready = screen.getByRole('link', { name: /Ready/ });
    expect(ready.getAttribute('href')).toContain('track=Cybersecurity');
  });
});
