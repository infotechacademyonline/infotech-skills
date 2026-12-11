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

function serviceWith(storage: StoragePort) {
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

  const service = createVersionsService({
    repository: {
      nextId: vi.fn(async () => '01a25f95-93e1-7efa-9619-691acb528968'),
      create,
    },
    products: {
      findIdBySlug: vi.fn(async () => ({ id: 'prod-1', title: 'A Workbook' })),
    },
    storage,
  });

  return { service, create };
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
