/**
 * page.test.tsx
 * The library's download button.
 *
 * The assertion that looks strange, and why it is the point
 * ---------------------------------------------------------
 * Most of these tests check what a buyer sees. One checks the TYPE of a
 * React element - `typeof element.type === 'string'` - which is not a
 * thing a user can perceive at all.
 *
 * It is here because <a> and <Link> are indistinguishable once rendered:
 * both produce an anchor with the same href, so every test written
 * against the DOM would pass either way. The difference is what Next
 * does with them. A <Link> is PREFETCHED when it scrolls into view, and
 * this href is a route handler that records a download event and mints a
 * signed URL before it answers. Swapping one for the other would mean
 * every library row that scrolled past counted as a download - silently,
 * in production, corrupting the figures 4.4's limits depend on.
 *
 * The page's comment explains that. A comment cannot fail a build. This
 * can.
 *
 * Note what is NOT tested here: that the download actually works. The
 * service's unit tests prove the ordering, the integration tests fetch
 * real bytes through a real signed URL, and download.spec.ts proves the
 * HTTP shell. This file is only about what the library offers.
 */
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntitlementRow } from '@/features/entitlements/server/entitlements.repository';

/*
 * Every one of these modules reaches for the database or the environment
 * when it loads. Mocking them is not about speed - it is that importing
 * the page at all would otherwise need a live Postgres and a full set of
 * secrets to render some HTML.
 */
const listForUser = vi.fn<() => Promise<EntitlementRow[]>>();
const downloadsAreConfigured = vi.fn<() => boolean>();
const readerIsConfigured = vi.fn<() => boolean>();

vi.mock('@/features/auth/server/session', () => ({
  requireUser: async () => ({ id: 'user-1', email: 'buyer@example.test' }),
}));

vi.mock('@/features/entitlements/server', () => ({
  entitlements: () => ({ listForUser }),
}));

vi.mock('@/features/downloads/server', () => ({
  downloadsAreConfigured: () => downloadsAreConfigured(),
}));

/* Mocked for the same reason as downloads: importing the real module
   reaches storage, which validates environment variables the moment it
   loads, and this test has none. */
vi.mock('@/features/reader/server', () => ({
  readerIsConfigured: () => readerIsConfigured(),
}));

import LibraryPage from './page';

function anEntitlement(
  overrides: Partial<EntitlementRow> = {},
): EntitlementRow {
  return {
    id: 'ent-1',
    productId: 'prod-1',
    productSlug: 'trace-incident-investigation',
    productTitle: 'TRACE Cybersecurity Incident Investigation Workbook',
    access: 'download',
    source: 'purchase',
    endsAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

/** Every element in a resolved tree, depth first. */
function* walk(
  node: unknown,
): Generator<ReactElement<Record<string, unknown>>> {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child);
    return;
  }

  if (!node || typeof node !== 'object' || !('type' in node)) return;

  const element = node as ReactElement<Record<string, unknown>>;
  yield element;
  yield* walk(element.props?.children);
}

function downloadLinksIn(tree: unknown) {
  return [...walk(tree)].filter((element) =>
    String(element.props?.href ?? '').startsWith('/api/download/'),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  downloadsAreConfigured.mockReturnValue(true);
  readerIsConfigured.mockReturnValue(true);
  listForUser.mockResolvedValue([anEntitlement()]);
});

describe('the library, when storage is configured', () => {
  it('offers a download that points at the route for that workbook', async () => {
    render(await LibraryPage());

    const link = screen.getByRole('link', {
      name: 'Download TRACE Cybersecurity Incident Investigation Workbook',
    });

    expect(link).toHaveAttribute(
      'href',
      '/api/download/trace-incident-investigation',
    );
  });

  it('uses a plain anchor, so Next never prefetches the download', async () => {
    const links = downloadLinksIn(await LibraryPage());

    expect(links).toHaveLength(1);
    /*
     * A host element's type is the string 'a'. A component - <Link> - is a
     * function or an object. This is the whole assertion.
     */
    expect(links[0]?.type).toBe('a');
  });

  it('names the workbook in the link, because every row says "Download"', async () => {
    listForUser.mockResolvedValue([
      anEntitlement({ id: 'a', productSlug: 'one', productTitle: 'First' }),
      anEntitlement({ id: 'b', productSlug: 'two', productTitle: 'Second' }),
    ]);

    render(await LibraryPage());

    expect(screen.getByRole('link', { name: 'Download First' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download Second' })).toBeTruthy();
  });

  it('offers nothing to download for a read-online entitlement', async () => {
    listForUser.mockResolvedValue([anEntitlement({ access: 'read_online' })]);

    const tree = await LibraryPage();
    render(tree);

    expect(downloadLinksIn(tree)).toHaveLength(0);
    /* The workbook is still listed - it is owned, just not downloadable. */
    expect(screen.getByRole('link', { name: 'View workbook' })).toBeTruthy();
  });
});

describe('the library, when storage is not configured', () => {
  beforeEach(() => {
    downloadsAreConfigured.mockReturnValue(false);
  });

  it('draws no button rather than one that leads to a 503', async () => {
    const tree = await LibraryPage();
    render(tree);

    expect(downloadLinksIn(tree)).toHaveLength(0);
    expect(screen.getByText('Downloads unavailable')).toBeTruthy();
  });

  it('still lists the workbook, because it is still owned', async () => {
    render(await LibraryPage());

    expect(
      screen.getByText('TRACE Cybersecurity Incident Investigation Workbook'),
    ).toBeTruthy();
  });
});

describe('reading online', () => {
  it('offers a Read link for a membership, which cannot download', async () => {
    listForUser.mockResolvedValue([anEntitlement({ access: 'read_online' })]);

    render(await LibraryPage());

    const read = screen.getByRole('link', { name: /read .* online/i });

    expect(read.getAttribute('href')).toBe(
      '/reader/trace-incident-investigation',
    );
  });

  it('offers it to a buyer too', async () => {
    listForUser.mockResolvedValue([anEntitlement({ access: 'download' })]);

    render(await LibraryPage());

    /* Owning the file is no reason to be made to download it before
       looking at it. */
    expect(screen.getByRole('link', { name: /read .* online/i })).toBeTruthy();
  });

  it('says so plainly when the reader has nowhere to read from', async () => {
    readerIsConfigured.mockReturnValue(false);
    listForUser.mockResolvedValue([anEntitlement({ access: 'read_online' })]);

    render(await LibraryPage());

    /* A dead button is a worse answer than an honest sentence - the same
       judgement the download button already makes. */
    expect(screen.queryByRole('link', { name: /read .* online/i })).toBeNull();
    expect(screen.getByText('Reading unavailable')).toBeTruthy();
  });
});
