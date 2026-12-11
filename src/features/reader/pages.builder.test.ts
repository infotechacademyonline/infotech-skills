/**
 * pages.builder.test.ts
 * Where each picture goes, and what is kept while it gets there.
 *
 * The renderer is faked here on purpose. Real rendering is ~2.4 seconds a
 * page, and none of these questions are about rendering - they are about
 * keys, content types and memory. The real renderer is exercised in
 * render.test.ts and in the publish integration test.
 */
import { describe, expect, it, vi } from 'vitest';
import { buildPages, type PageStorage } from './pages.builder';
import type { RenderedPage } from './render';

const PRODUCT = '01a25f95-93e1-7efa-9619-691acb528968';
const VERSION = '01a26245-eece-753a-8aff-c35cab16c7e3';

function aPage(pageNumber: number): RenderedPage {
  return {
    pageNumber,
    widthPt: 595.28,
    heightPt: 841.89,
    text: `the words on page ${pageNumber}`,
    images: [
      {
        size: 'reading',
        bytes: new Uint8Array([1, 2, 3]),
        widthPx: 1200,
        heightPx: 1699,
      },
      {
        size: 'zoom',
        bytes: new Uint8Array([4, 5, 6]),
        widthPx: 2400,
        heightPx: 3398,
      },
    ],
  };
}

function fakeStorage() {
  const put = vi.fn(async () => undefined);
  return { put } as PageStorage & { put: ReturnType<typeof vi.fn> };
}

function renderer(pages: RenderedPage[]) {
  return async function* () {
    for (const page of pages) {
      yield page;
    }
  };
}

describe('putting the pages in the bucket', () => {
  it('stores both sizes of every page, where the reader will look', async () => {
    const storage = fakeStorage();

    await buildPages(
      { storage, render: renderer([aPage(1), aPage(2)]) },
      { productId: PRODUCT, versionId: VERSION, body: new Uint8Array([0]) },
    );

    const keys = storage.put.mock.calls.map(
      (call) => (call[0] as { key: string }).key,
    );

    expect(keys).toEqual([
      `products/${PRODUCT}/versions/${VERSION}/pages/1-reading.webp`,
      `products/${PRODUCT}/versions/${VERSION}/pages/1-zoom.webp`,
      `products/${PRODUCT}/versions/${VERSION}/pages/2-reading.webp`,
      `products/${PRODUCT}/versions/${VERSION}/pages/2-zoom.webp`,
    ]);
  });

  it('labels them as WebP, because a browser believes the header', async () => {
    const storage = fakeStorage();

    await buildPages(
      { storage, render: renderer([aPage(1)]) },
      { productId: PRODUCT, versionId: VERSION, body: new Uint8Array([0]) },
    );

    for (const call of storage.put.mock.calls) {
      expect((call[0] as { contentType: string }).contentType).toBe(
        'image/webp',
      );
    }
  });

  it('hands back what the database needs and not the pictures', async () => {
    const storage = fakeStorage();

    const built = await buildPages(
      { storage, render: renderer([aPage(1), aPage(2)]) },
      { productId: PRODUCT, versionId: VERSION, body: new Uint8Array([0]) },
    );

    expect(built).toEqual([
      {
        pageNumber: 1,
        widthPt: 595.28,
        heightPt: 841.89,
        text: 'the words on page 1',
      },
      {
        pageNumber: 2,
        widthPt: 595.28,
        heightPt: 841.89,
        text: 'the words on page 2',
      },
    ]);

    /* The bytes are uploaded and dropped. Holding 400 images to return
       them at the end would undo the renderer's whole memory design. */
    expect(JSON.stringify(built)).not.toContain('bytes');
  });

  it('uploads each page before asking for the next', async () => {
    const storage = fakeStorage();
    const order: string[] = [];

    storage.put.mockImplementation(async (input: unknown) => {
      order.push(`put ${(input as { key: string }).key.split('/').pop()}`);
    });

    async function* watched() {
      for (const number of [1, 2]) {
        order.push(`render ${number}`);
        yield aPage(number);
      }
    }

    await buildPages(
      { storage, render: watched },
      { productId: PRODUCT, versionId: VERSION, body: new Uint8Array([0]) },
    );

    /*
     * Interleaved, not batched. This is the difference between a 200-page
     * workbook costing a few megabytes of memory and costing 87 of them.
     */
    expect(order).toEqual([
      'render 1',
      'put 1-reading.webp',
      'put 1-zoom.webp',
      'render 2',
      'put 2-reading.webp',
      'put 2-zoom.webp',
    ]);
  });

  it('stops at the first upload that fails', async () => {
    const storage = fakeStorage();
    storage.put.mockRejectedValueOnce(new Error('the bucket said no'));

    await expect(
      buildPages(
        { storage, render: renderer([aPage(1), aPage(2)]) },
        { productId: PRODUCT, versionId: VERSION, body: new Uint8Array([0]) },
      ),
    ).rejects.toThrow('the bucket said no');

    /* One attempt, then out. Carrying on would publish a workbook with a
       hole in it, and the hole would be invisible until a member hit it. */
    expect(storage.put).toHaveBeenCalledTimes(1);
  });
});
