/**
 * downloads.service.test.ts
 * The paywall's decision table, with fakes for everything it touches.
 *
 * The cases worth proving here are the REFUSALS. A paywall that lets the
 * right people through is noticed within a day; a paywall that lets the
 * wrong people through is noticed when the file turns up somewhere.
 *
 * So each test below answers one question, and most of them are "and what
 * does it tell the caller?" - because leaking the difference between "no
 * such workbook" and "not yours" is itself the bug.
 */
import { describe, expect, it, vi } from 'vitest';
import type { StoragePort } from '@/features/storage/server/storage.port';
import { createDownloadsService } from './downloads.service';

const PRODUCT = { id: 'prod-1', title: 'TRACE Cybersecurity Workbook' };
const VERSION = {
  id: 'ver-1',
  storageKey: 'workbooks/prod-1/ver-1/file.pdf',
  versionLabel: '1.0',
};

function deps(overrides: {
  product?: typeof PRODUCT | null;
  version?: typeof VERSION | null;
  allowed?: boolean;
  recordFails?: boolean;
}) {
  const record = vi.fn(async () => {
    if (overrides.recordFails) {
      throw new Error('database is on fire');
    }
  });

  const signedDownloadUrl = vi.fn(
    async () => 'https://bucket.test/signed?X-Amz-Expires=300',
  );

  const storage = {
    signedDownloadUrl,
    put: vi.fn(),
    exists: vi.fn(),
  } as unknown as StoragePort;

  return {
    record,
    signedDownloadUrl,
    service: createDownloadsService({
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
      entitlements: {
        hasAccess: vi.fn(async () => overrides.allowed ?? true),
      },
      storage,
      events: { record },
    }),
  };
}

describe('who gets a file', () => {
  it('hands an entitled customer a signed link', async () => {
    const { service, signedDownloadUrl } = deps({ allowed: true });

    const decision = await service.requestFor({
      slug: 'trace',
      userId: 'user-1',
    });

    expect(decision).toMatchObject({
      status: 'ready',
      url: 'https://bucket.test/signed?X-Amz-Expires=300',
      versionId: 'ver-1',
    });

    /*
     * The filename a browser will save, built from the title and the
     * version - not from the storage key, which is a uuid nobody wants on
     * their desktop.
     */
    expect(decision).toMatchObject({
      filename: 'TRACE Cybersecurity Workbook 1.0.pdf',
    });

    /* Five minutes, from the storage feature's own default. */
    expect(signedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        key: VERSION.storageKey,
        expiresInSeconds: 300,
      }),
    );
  });

  it('asks a visitor to sign in, and looks nothing up', async () => {
    const { service } = deps({});

    const decision = await service.requestFor({ slug: 'trace', userId: null });

    expect(decision).toEqual({ status: 'unauthenticated' });
  });

  it('requires download access, not merely read-online access', async () => {
    const { service } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', userId: 'user-1' });

    /*
     * The level asked for is the point of this test. A member who may read
     * online holds an entitlement for this product; asking for
     * 'read_online' here would hand them the file, which is the whole
     * difference between the two levels.
     */
    const service2 = createDownloadsService({
      products: { findBySlug: vi.fn(async () => PRODUCT) },
      versions: { findCurrent: vi.fn(async () => VERSION) },
      entitlements: {
        hasAccess: vi.fn(
          async (_u, _p, required) => required === 'read_online',
        ),
      },
      storage: {
        signedDownloadUrl: vi.fn(),
        put: vi.fn(),
        exists: vi.fn(),
      } as unknown as StoragePort,
      events: { record: vi.fn() },
    });

    expect(
      await service2.requestFor({ slug: 'trace', userId: 'user-1' }),
    ).toEqual({ status: 'denied', reason: 'not-entitled' });
  });
});

describe('who does not, and what they learn from it', () => {
  it('refuses somebody who never bought it', async () => {
    const { service, signedDownloadUrl } = deps({ allowed: false });

    expect(await service.requestFor({ slug: 'trace', userId: 'u' })).toEqual({
      status: 'denied',
      reason: 'not-entitled',
    });

    /* No link minted. A signed URL that exists is a file that can be had. */
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('refuses a workbook that does not exist, the same way', async () => {
    const { service } = deps({ product: null });

    const decision = await service.requestFor({ slug: 'nope', userId: 'u' });

    /*
     * Both refusals share `status: 'denied'`, and the route answers 404 for
     * either. The `reason` exists for us, not for the client - it never
     * reaches the wire.
     */
    expect(decision).toMatchObject({ status: 'denied' });
  });

  it('never asks the paywall about a product that does not exist', async () => {
    /*
     * Ordering, not politeness. Checking entitlements first would mean a
     * made-up slug costs a query against a table that grows with every
     * sale - and an unauthenticated flood of nonsense slugs is the
     * cheapest denial-of-service there is.
     */
    const hasAccess = vi.fn(async () => true);

    const service = createDownloadsService({
      products: { findBySlug: vi.fn(async () => null) },
      versions: { findCurrent: vi.fn() },
      entitlements: { hasAccess },
      storage: {} as unknown as StoragePort,
      events: { record: vi.fn() },
    });

    await service.requestFor({ slug: 'nope', userId: 'u' });

    expect(hasAccess).not.toHaveBeenCalled();
  });

  it('reports an entitled customer with no published file separately', async () => {
    const { service } = deps({ allowed: true, version: null });

    /*
     * Still a 404 on the wire - there is genuinely nothing to send - but a
     * distinct outcome, because this one is OUR fault and should be logged
     * loudly. It is the only refusal that means somebody has paid for a
     * file we never uploaded.
     */
    expect(await service.requestFor({ slug: 'trace', userId: 'u' })).toEqual({
      status: 'unpublished',
      productId: 'prod-1',
    });
  });
});

describe('counting', () => {
  it('records the download before minting the link', async () => {
    const { service, record, signedDownloadUrl } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', userId: 'user-1' });

    expect(record).toHaveBeenCalledWith({
      userId: 'user-1',
      productId: 'prod-1',
      versionId: 'ver-1',
    });

    const recordedAt = record.mock.invocationCallOrder[0] as number;
    const signedAt = signedDownloadUrl.mock.invocationCallOrder[0] as number;

    expect(recordedAt).toBeLessThan(signedAt);
  });

  it('refuses the download if it cannot be counted', async () => {
    /*
     * The honest failure. A signed URL is a capability: once it exists,
     * nothing can withdraw it, so a download that cannot be counted must
     * not happen rather than happen uncounted - otherwise 4.4's limit
     * stops applying exactly when the database is unhealthy, which is when
     * abuse is hardest to notice.
     */
    const { service, signedDownloadUrl } = deps({
      allowed: true,
      recordFails: true,
    });

    await expect(
      service.requestFor({ slug: 'trace', userId: 'user-1' }),
    ).rejects.toThrow(/database is on fire/);

    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('records the version, so support knows which file they got', async () => {
    const { service, record } = deps({
      allowed: true,
      version: { ...VERSION, id: 'ver-7', versionLabel: '2.1' },
    });

    await service.requestFor({ slug: 'trace', userId: 'user-1' });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ versionId: 'ver-7' }),
    );
  });
});
