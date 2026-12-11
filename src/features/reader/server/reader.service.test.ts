/**
 * reader.service.test.ts
 * The reader's paywall, which is the download paywall asked again.
 *
 * As in the downloads tests, the cases that matter are the REFUSALS, and
 * what they tell the caller. A reader that lets the wrong person through
 * is discovered when a workbook turns up on a forum.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createReaderService,
  isReaderSize,
  PAGE_URL_SECONDS,
} from './reader.service';

const PRODUCT = { id: 'prod-1', title: 'TRACE Cybersecurity Workbook' };
const VERSION = { id: 'ver-1' };
const PAGE = { pageNumber: 3, widthPt: 595.28, heightPt: 841.89 };
const USER_ID = '01a26245-eece-753a-8aff-c35cab16c7e3';

function deps(
  overrides: {
    product?: typeof PRODUCT | null;
    version?: typeof VERSION | null;
    page?: typeof PAGE | null;
    allowed?: boolean;
  } = {},
) {
  /* Typed parameter, so the assertions below can read what it was
     called with rather than casting an untyped tuple. */
  const signedDownloadUrl = vi.fn(
    async (_request: {
      key: string;
      expiresInSeconds?: number;
      filename?: string;
    }) => 'https://bucket.test/signed?X-Amz-Expires=60',
  );
  const hasAccess = vi.fn(async () => overrides.allowed ?? true);
  const findPage = vi.fn(async () =>
    overrides.page === undefined ? PAGE : overrides.page,
  );

  return {
    signedDownloadUrl,
    hasAccess,
    findPage,
    service: createReaderService({
      products: {
        findBySlug: vi.fn(async () =>
          overrides.product === undefined ? PRODUCT : overrides.product,
        ),
      },
      versions: {
        findCurrent: vi.fn(async () =>
          overrides.version === undefined ? VERSION : overrides.version,
        ),
      },
      entitlements: { hasAccess },
      pages: { findPage },
      storage: { signedDownloadUrl },
    }),
  };
}

const ask = {
  slug: 'trace',
  pageNumber: 3,
  size: 'reading' as const,
  userId: USER_ID,
};

describe('who may see a page', () => {
  it('gives an entitled member a link to the page they asked for', async () => {
    const { service, signedDownloadUrl } = deps();

    const decision = await service.pageFor(ask);

    expect(decision).toMatchObject({
      status: 'ready',
      pageNumber: 3,
      widthPt: 595.28,
      expiresInSeconds: PAGE_URL_SECONDS,
    });

    expect(signedDownloadUrl).toHaveBeenCalledWith({
      key: 'products/prod-1/versions/ver-1/pages/3-reading.webp',
      expiresInSeconds: 60,
    });
  });

  it('asks for read_online, so a membership is enough', async () => {
    const { service, hasAccess } = deps();

    await service.pageFor(ask);

    /*
     * Not 'download'. A membership grants reading and nothing else, and
     * the ranking in the entitlements feature already lets a buyer -
     * who holds 'download' - satisfy this. Asking for 'download' here
     * would lock members out of the one thing they pay for.
     */
    expect(hasAccess).toHaveBeenCalledWith(USER_ID, 'prod-1', 'read_online');
  });

  it('signs nothing for a signed-out visitor', async () => {
    const { service, signedDownloadUrl } = deps();

    const decision = await service.pageFor({ ...ask, userId: null });

    expect(decision).toEqual({ status: 'unauthenticated' });
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('signs nothing for somebody who is not entitled', async () => {
    const { service, signedDownloadUrl } = deps({ allowed: false });

    const decision = await service.pageFor(ask);

    expect(decision).toEqual({ status: 'denied', reason: 'not-entitled' });
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('never asks the paywall about a workbook that does not exist', async () => {
    const { service, hasAccess } = deps({ product: null });

    const decision = await service.pageFor(ask);

    /* Ordering, as in downloads: a made-up slug must not cost a query
       against a table that grows with every sale. */
    expect(decision).toEqual({ status: 'denied', reason: 'no-such-product' });
    expect(hasAccess).not.toHaveBeenCalled();
  });

  it('refuses a page the workbook does not have, before signing', async () => {
    const { service, signedDownloadUrl } = deps({ page: null });

    const decision = await service.pageFor({ ...ask, pageNumber: 400 });

    /*
     * Our 404, not the bucket's. A signed link to a missing object gets
     * answered with S3's XML error inside the member's browser, which
     * tells them nothing and looks like we lost their workbook.
     */
    expect(decision).toEqual({ status: 'no-such-page' });
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('says so when the workbook has no published version', async () => {
    const { service } = deps({ version: null });

    expect(await service.pageFor(ask)).toEqual({
      status: 'unpublished',
      productId: 'prod-1',
    });
  });

  it('asks the bucket for the size the member asked for', async () => {
    const { service, signedDownloadUrl } = deps();

    await service.pageFor({ ...ask, size: 'zoom' });

    expect(signedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'products/prod-1/versions/ver-1/pages/3-zoom.webp',
      }),
    );
  });

  it('does not ask for a filename, which would force a download', async () => {
    const { service, signedDownloadUrl } = deps();

    await service.pageFor(ask);

    /*
     * `filename` makes the signed URL carry Content-Disposition:
     * attachment. Right for a workbook somebody is saving, wrong for an
     * image an <img> has to display - the browser would offer to save
     * every page instead of showing it.
     */
    expect(signedDownloadUrl.mock.calls[0]?.[0].filename).toBeUndefined();
  });

  it('expires the link in a minute, not the usual five', async () => {
    const { service, signedDownloadUrl } = deps();

    await service.pageFor(ask);

    expect(signedDownloadUrl.mock.calls[0]?.[0].expiresInSeconds).toBe(60);
  });
});

describe('which sizes exist', () => {
  it('knows the two it serves', () => {
    expect(isReaderSize('reading')).toBe(true);
    expect(isReaderSize('zoom')).toBe(true);
  });

  it('rejects anything else rather than falling back', () => {
    /* A typo should not silently cost four times the bytes, and an
       arbitrary string must never reach a storage key. */
    for (const value of ['', 'READING', 'huge', '../../etc', 1, null]) {
      expect(isReaderSize(value)).toBe(false);
    }
  });
});
