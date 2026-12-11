/**
 * versions.service.test.ts
 * The ordering guarantee, tested with fakes instead of a bucket.
 *
 * This file exists because of a mutation that broke nothing. Deleting the
 * post-upload `exists` confirmation left all 22 integration tests green -
 * which meant the line was decoration rather than a guarantee, since no
 * test could produce the situation it defends against: a `put` that
 * resolves while the object is not there.
 *
 * A real bucket cannot be made to do that on demand. A fake can, and the
 * property being asserted is OURS rather than the bucket's: no row may ever
 * claim a file that is not in the bucket.
 */
import { describe, expect, it, vi } from 'vitest';
import type { BuiltPage } from '@/features/reader/pages.builder';
import type { StoragePort } from '@/features/storage/server';
import type { VersionRow } from './versions.repository';
import { createVersionsService, VersionError } from './versions.service';

const PDF = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');

function fakeStorage(overrides: Partial<StoragePort> = {}): StoragePort {
  return {
    put: vi.fn(async () => undefined),
    exists: vi.fn(async () => true),
    get: vi.fn(async () => PDF),
    signedDownloadUrl: vi.fn(async () => 'https://example.test/signed'),
    ...overrides,
  };
}

function serviceWith(storage: StoragePort, builtPages: BuiltPage[] = []) {
  const create = vi.fn(
    async (input: { id: string; storageKey: string }): Promise<VersionRow> => ({
      id: input.id,
      productId: 'prod-1',
      versionLabel: '1.0',
      storageKey: input.storageKey,
      fileSizeBytes: PDF.length,
      pageCount: null,
      checksumSha256: 'abc',
      changelog: null,
      isCurrent: true,
      publishedAt: new Date(),
    }),
  );

  const pages = fakePages(builtPages);

  const service = createVersionsService({
    repository: {
      nextId: vi.fn(async () => '01a25f95-93e1-7efa-9619-691acb528968'),
      create,
    },
    products: {
      findIdBySlug: vi.fn(async () => ({ id: 'prod-1', title: 'A Workbook' })),
    },
    storage,
    pages,
  });

  return { service, create, pages };
}

/**
 * A page builder that renders nothing.
 *
 * Deliberately explicit rather than an optional dependency the service
 * could skip. Real rendering is ~2.4 seconds a page, so these tests would
 * crawl; but an optional dependency would also mean a publish path that
 * silently produces no pages, which is a far worse thing to have than a
 * fake in a test file.
 */
function fakePages(built: BuiltPage[] = []) {
  return {
    build: vi.fn(async () => built),
    save: vi.fn(async () => undefined),
  };
}

describe('bytes first, row second', () => {
  it('writes the row once the object is confirmed', async () => {
    const storage = fakeStorage();
    const { service, create } = serviceWith(storage);

    const published = await service.publish({
      productSlug: 'a-workbook',
      versionLabel: '1.0',
      body: PDF,
      filename: 'w.pdf',
      makeCurrent: true,
    });

    expect(storage.put).toHaveBeenCalled();
    expect(create).toHaveBeenCalled();
    expect(published.downloadFilename).toBe('A Workbook 1.0.pdf');
  });

  it('writes NO row when the upload resolves but the object is absent', async () => {
    /*
     * THE test this file was written for. An upload that resolves is not
     * the same claim as an object that exists, and the consequence of
     * confusing them is a catalogue entry a customer can buy and never
     * download - discovered by the customer, days later.
     */
    const storage = fakeStorage({ exists: vi.fn(async () => false) });
    const { service, create } = serviceWith(storage);

    await expect(
      service.publish({
        productSlug: 'a-workbook',
        versionLabel: '1.0',
        body: PDF,
        filename: 'w.pdf',
      }),
    ).rejects.toThrow(VersionError);

    expect(storage.put).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('never uploads anything it has already decided to refuse', async () => {
    /*
     * The order matters in the other direction too: every validation runs
     * before `put`, so a rejected file leaves nothing behind in the bucket
     * to sweep up later.
     */
    const storage = fakeStorage();
    const { service } = serviceWith(storage);

    await expect(
      service.publish({
        productSlug: 'a-workbook',
        versionLabel: '1.0',
        body: new TextEncoder().encode('<html>'),
        filename: 'w.pdf',
      }),
    ).rejects.toThrow(VersionError);

    expect(storage.put).not.toHaveBeenCalled();
  });
});

/*
 * Pages. The reader cannot exist without them, so publishing has to be
 * where they come from - and has to refuse rather than publish a workbook
 * nobody can open.
 */
describe('a published workbook has pages', () => {
  const twoPages: BuiltPage[] = [
    { pageNumber: 1, widthPt: 595.28, heightPt: 841.89, text: 'Page one' },
    { pageNumber: 2, widthPt: 595.28, heightPt: 841.89, text: 'Page two' },
  ];

  it('renders the pages and records how many there are', async () => {
    const storage = fakeStorage();
    const { service, create, pages } = serviceWith(storage, twoPages);

    await service.publish({
      productSlug: 'a-workbook',
      versionLabel: '1.0',
      body: PDF,
      filename: 'w.pdf',
    });

    expect(pages.build).toHaveBeenCalled();
    expect(pages.save).toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ pageCount: 2 }),
    );
  });

  it('believes the renderer over the caller', async () => {
    const storage = fakeStorage();
    const { service, create } = serviceWith(storage, twoPages);

    await service.publish({
      productSlug: 'a-workbook',
      versionLabel: '1.0',
      body: PDF,
      filename: 'w.pdf',
      /* Somebody typed this in. They were wrong. */
      pageCount: 99,
    });

    /*
     * The count in the row is the number of pictures that exist in the
     * bucket, because that is what the reader will page through. A typed
     * guess would send a member to page 99 of a 2-page workbook.
     */
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ pageCount: 2 }),
    );
  });

  it('renders before it writes the row, not after', async () => {
    const storage = fakeStorage();
    const { service, create, pages } = serviceWith(storage, twoPages);

    pages.build.mockRejectedValueOnce(new Error('pdf.js fell over'));

    await expect(
      service.publish({
        productSlug: 'a-workbook',
        versionLabel: '1.0',
        body: PDF,
        filename: 'w.pdf',
      }),
    ).rejects.toThrow('pdf.js fell over');

    /*
     * No row, so no version, so nothing is published. The alternative -
     * publish now and render later - is how a store sells a workbook that
     * opens to a blank reader.
     */
    expect(create).not.toHaveBeenCalled();
  });

  it('publishes an epub with no pages rather than refusing it', async () => {
    const storage = fakeStorage();
    const { service, create, pages } = serviceWith(storage, twoPages);

    await service.publish({
      productSlug: 'a-workbook',
      versionLabel: '1.0',
      body: new TextEncoder().encode('PK\u0003\u0004 epub-ish'),
      filename: 'w.epub',
    });

    /*
     * pdf.js cannot open an epub, so there is nothing to render. It is
     * still publishable as a download - the same gap 4.3 left by serving
     * epubs unstamped, and recorded rather than hidden.
     */
    expect(pages.build).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ pageCount: null }),
    );
  });
});
