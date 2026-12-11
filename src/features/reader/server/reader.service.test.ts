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
    /** A marked copy that is already in the bucket. */
    marked?: string;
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

  /*
   * A bucket that remembers. The marking path asks whether a copy is
   * already there and writes one when it is not, so a fake that always
   * says "no" would hide the caching entirely.
   */
  const objects = new Map<string, Uint8Array>();
  objects.set(
    'products/prod-1/versions/ver-1/pages/3-reading.webp',
    new Uint8Array([1, 2, 3]),
  );
  objects.set(
    'products/prod-1/versions/ver-1/pages/3-zoom.webp',
    new Uint8Array([4, 5, 6]),
  );
  if (overrides.marked) {
    objects.set(overrides.marked, new Uint8Array([9, 9, 9]));
  }

  const listForVersion = vi.fn(async () => [
    PAGE,
    { pageNumber: 4, widthPt: 595.28, heightPt: 841.89 },
  ]);
  const exists = vi.fn(async (key: string) => objects.has(key));
  const get = vi.fn(async (key: string) => {
    const found = objects.get(key);
    if (!found) throw new Error(`no such object: ${key}`);
    return found;
  });
  const put = vi.fn(
    async (object: {
      key: string;
      body: Uint8Array | string;
      contentType: string;
    }) => {
      objects.set(object.key, object.body as Uint8Array);
    },
  );
  const mark = vi.fn(
    async (_input: { bytes: Uint8Array; reference: string }) =>
      new Uint8Array([7, 7, 7]),
  );

  return {
    signedDownloadUrl,
    hasAccess,
    findPage,
    listForVersion,
    exists,
    get,
    put,
    mark,
    objects,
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
      pages: { findPage, listForVersion },
      storage: { signedDownloadUrl, exists, get, put },
      mark,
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

    /* THEIR copy, not the clean one. */
    expect(signedDownloadUrl).toHaveBeenCalledWith({
      key: `marked/${USER_ID}/ver-1/pages/3-reading.webp`,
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
        key: `marked/${USER_ID}/ver-1/pages/3-zoom.webp`,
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

describe('opening a workbook', () => {
  it('gives the reader the title and the pages', async () => {
    const { service } = deps();

    expect(
      await service.openingFor({ slug: 'trace', userId: USER_ID }),
    ).toEqual({
      status: 'ready',
      title: 'TRACE Cybersecurity Workbook',
      pages: [PAGE, { pageNumber: 4, widthPt: 595.28, heightPt: 841.89 }],
    });
  });

  it('refuses a signed-out visitor without touching the catalogue', async () => {
    const { service, listForVersion } = deps();

    expect(await service.openingFor({ slug: 'trace', userId: null })).toEqual({
      status: 'unauthenticated',
    });
    expect(listForVersion).not.toHaveBeenCalled();
  });

  it('refuses somebody who is not entitled', async () => {
    const { service, listForVersion } = deps({ allowed: false });

    expect(
      await service.openingFor({ slug: 'trace', userId: USER_ID }),
    ).toEqual({ status: 'denied', reason: 'not-entitled' });

    /* Not even the page COUNT leaks to someone who has not bought it. */
    expect(listForVersion).not.toHaveBeenCalled();
  });

  it('guards opening and reading with the same gate', async () => {
    /*
     * The two entry points ask the same question - who are you, do you
     * own this, is it published - and the danger is that they drift,
     * leaving a reader that lists pages it then refuses to show. Both
     * are asked here with the same refusal set up.
     */
    for (const override of [
      { allowed: false },
      { product: null },
      { version: null },
    ] as const) {
      const { service } = deps(override);

      const opening = await service.openingFor({
        slug: 'trace',
        userId: USER_ID,
      });
      const page = await service.pageFor(ask);

      expect(opening.status).toBe(page.status);
    }
  });
});

describe("the member's own copy", () => {
  it('never signs the clean page', async () => {
    const { service, signedDownloadUrl } = deps();

    await service.pageFor(ask);

    /*
     * The one assertion this whole feature exists for. A clean page
     * handed to a member is a page that, if it leaks, points at nobody.
     */
    const key = signedDownloadUrl.mock.calls[0]?.[0].key ?? '';
    expect(key.startsWith('marked/')).toBe(true);
    expect(key).not.toContain('products/');
  });

  it('marks the page with the account code, not the raw id', async () => {
    const { service, mark } = deps();

    await service.pageFor(ask);

    /* ISK-<last 8 hex>, uppercase - the code support can read out on a
       call, not a uuid nobody can quote down a phone. */
    expect(mark).toHaveBeenCalledWith({
      bytes: new Uint8Array([1, 2, 3]),
      reference: 'ISK-AB16C7E3',
    });
  });

  it('keeps the copy, and does not make it twice', async () => {
    const { service, mark, put } = deps();

    await service.pageFor(ask);
    await service.pageFor(ask);
    await service.pageFor(ask);

    /* 300 ms a page the first time is a cost worth paying once. Paying
       it on every page turn is not. */
    expect(mark).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('does not re-read the clean page when a copy already exists', async () => {
    const { service, get, mark } = deps({
      marked: `marked/${USER_ID}/ver-1/pages/3-reading.webp`,
    });

    await service.pageFor(ask);

    expect(get).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
  });

  it('gives two members two different copies', async () => {
    const other = '01a26245-eece-753a-8aff-000000000001';
    const { service, signedDownloadUrl } = deps();

    await service.pageFor(ask);
    await service.pageFor({ ...ask, userId: other });

    const first = signedDownloadUrl.mock.calls[0]?.[0].key;
    const second = signedDownloadUrl.mock.calls[1]?.[0].key;

    expect(first).not.toEqual(second);
  });

  it('stores the copy as a WebP, so the browser displays it', async () => {
    const { service, put } = deps();

    await service.pageFor(ask);

    expect(put.mock.calls[0]?.[0].contentType).toBe('image/webp');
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
