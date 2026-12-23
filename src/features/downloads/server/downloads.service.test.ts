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
import {
  createDownloadsService,
  DEFAULT_DOWNLOAD_LIMIT,
  HOURLY_DOWNLOAD_LIMIT,
} from './downloads.service';

const PRODUCT = {
  id: 'prod-1',
  title: 'TRACE Cybersecurity Workbook',
  /* NULL: this product has no opinion, so the house default of 5 applies. */
  downloadLimit: null as number | null,
};
const VERSION = {
  id: 'ver-1',
  storageKey: 'workbooks/prod-1/ver-1/file.pdf',
  versionLabel: '1.0',
};

/*
 * A real uuid, not 'user-1'. The account reference is derived from the
 * id's hex digits, so a made-up id is not merely unrealistic here - it
 * cannot produce a reference at all, which is how the first run of these
 * tests failed.
 */
const USER_ID = '01a26245-eece-753a-8aff-c35cab16c7e3';
const USER_REFERENCE = 'ISK-AB16C7E3';
const STAMPED_KEY = `stamped/${USER_ID}/ver-1.pdf`;

const USER = {
  id: USER_ID,
  name: 'Jane Doe',
  email: 'jane@example.test',
};

const MASTER = new TextEncoder().encode('%PDF-1.7 master');
const STAMPED = new TextEncoder().encode('%PDF-1.7 stamped');
const ISSUED_AT = new Date('2026-11-26T12:00:00Z');

/** An extra of the current release, as the file lookup returns it. */
const EXTRA = {
  id: '01a26245-eece-753a-8aff-c35cab16c7f0',
  versionId: 'ver-1',
  role: 'extra' as const,
  storageKey: 'workbooks/prod-1/ver-1/extras/lab-files.pdf',
  filename: 'lab-files.pdf',
};

function deps(overrides: {
  product?: typeof PRODUCT | null;
  version?: typeof VERSION | null;
  file?: typeof EXTRA | null;
  allowed?: boolean;
  recordFails?: boolean;
  alreadyStamped?: boolean;
  downloadsOfProduct?: number;
  downloadsThisHour?: number;
  oldestThisHour?: Date | null;
}) {
  const record = vi.fn(async () => {
    if (overrides.recordFails) {
      throw new Error('database is on fire');
    }
  });

  const signedDownloadUrl = vi.fn(
    async (_input: {
      key: string;
      expiresInSeconds: number;
      filename?: string;
    }) => 'https://bucket.test/signed?X-Amz-Expires=300',
  );

  const countSince = vi.fn(async () => overrides.downloadsOfProduct ?? 0);
  const countForUserSince = vi.fn(async () => ({
    count: overrides.downloadsThisHour ?? 0,
    oldestAt: overrides.oldestThisHour ?? null,
  }));

  const exists = vi.fn(async () => overrides.alreadyStamped ?? false);
  const get = vi.fn(async () => MASTER);
  const put = vi.fn(
    async (_input: { key: string; body: Uint8Array; contentType: string }) =>
      undefined,
  );

  const storage = {
    signedDownloadUrl,
    put,
    exists,
    get,
  } as unknown as StoragePort;

  const stamp = vi.fn(async () => STAMPED);

  return {
    record,
    countSince,
    countForUserSince,
    signedDownloadUrl,
    exists,
    get,
    put,
    stamp,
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
      files: {
        byId: vi.fn(async () =>
          overrides.file === undefined ? EXTRA : overrides.file,
        ),
      },
      entitlements: {
        hasAccess: vi.fn(async () => overrides.allowed ?? true),
      },
      storage,
      stamping: { stamp },
      now: () => ISSUED_AT,
      events: { record, countSince, countForUserSince },
    }),
  };
}

describe('who gets a file', () => {
  it('hands an entitled customer a signed link', async () => {
    const { service, signedDownloadUrl } = deps({ allowed: true });

    const decision = await service.requestFor({
      slug: 'trace',
      user: USER,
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

    /*
     * Five minutes, from the storage feature's own default - and the
     * STAMPED key, not the master. This assertion named the master until
     * 4.3; a customer must never be handed a link to the unstamped file.
     */
    expect(signedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        key: STAMPED_KEY,
        expiresInSeconds: 300,
      }),
    );
  });

  it('asks a visitor to sign in, and looks nothing up', async () => {
    const { service } = deps({});

    const decision = await service.requestFor({ slug: 'trace', user: null });

    expect(decision).toEqual({ status: 'unauthenticated' });
  });

  it('requires download access, not merely read-online access', async () => {
    const { service } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', user: USER });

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
        get: vi.fn(),
      } as unknown as StoragePort,
      stamping: { stamp: vi.fn() },
      events: {
        record: vi.fn(),
        countSince: vi.fn(),
        countForUserSince: vi.fn(),
      },
    });

    expect(await service2.requestFor({ slug: 'trace', user: USER })).toEqual({
      status: 'denied',
      reason: 'not-entitled',
    });
  });
});

describe('who does not, and what they learn from it', () => {
  it('refuses somebody who never bought it', async () => {
    const { service, signedDownloadUrl } = deps({ allowed: false });

    expect(await service.requestFor({ slug: 'trace', user: USER })).toEqual({
      status: 'denied',
      reason: 'not-entitled',
    });

    /* No link minted. A signed URL that exists is a file that can be had. */
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('refuses a workbook that does not exist, the same way', async () => {
    const { service } = deps({ product: null });

    const decision = await service.requestFor({ slug: 'nope', user: USER });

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
      stamping: { stamp: vi.fn() },
      events: {
        record: vi.fn(),
        countSince: vi.fn(),
        countForUserSince: vi.fn(),
      },
    });

    await service.requestFor({ slug: 'nope', user: USER });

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
    expect(await service.requestFor({ slug: 'trace', user: USER })).toEqual({
      status: 'unpublished',
      productId: 'prod-1',
    });
  });
});

describe('counting', () => {
  it('records the download before minting the link', async () => {
    const { service, record, signedDownloadUrl } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', user: USER });

    expect(record).toHaveBeenCalledWith({
      userId: USER_ID,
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
      service.requestFor({ slug: 'trace', user: USER }),
    ).rejects.toThrow(/database is on fire/);

    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('records the version, so support knows which file they got', async () => {
    const { service, record } = deps({
      allowed: true,
      version: { ...VERSION, id: 'ver-7', versionLabel: '2.1' },
    });

    await service.requestFor({ slug: 'trace', user: USER });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ versionId: 'ver-7' }),
    );
  });
});

describe('the stamped copy', () => {
  it('stamps on the first download and serves that copy, not the master', async () => {
    const { service, stamp, signedDownloadUrl, put } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', user: USER });

    expect(stamp).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({
        key: STAMPED_KEY,
        contentType: 'application/pdf',
      }),
    );
    /*
     * The assertion that matters: the link points at the stamped object.
     * Signing the master would hand over an unstamped file while every
     * other test still passed.
     */
    expect(signedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({ key: STAMPED_KEY }),
    );
  });

  it('reuses a copy that already exists instead of stamping again', async () => {
    const { service, stamp, get, put, signedDownloadUrl } = deps({
      allowed: true,
      alreadyStamped: true,
    });

    await service.requestFor({ slug: 'trace', user: USER });

    /* Not stamped, and the master never even read - the point of caching. */
    expect(stamp).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(signedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({ key: STAMPED_KEY }),
    );
  });

  it('gives the stamper the buyer, not just the id', async () => {
    const { service, stamp } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', user: USER });

    expect(stamp).toHaveBeenCalledWith(MASTER, {
      licensedTo: 'Jane Doe',
      email: 'jane@example.test',
      reference: USER_REFERENCE,
      issuedAt: ISSUED_AT,
    });
  });

  it('stamps before it counts the download', async () => {
    const { service, stamp, record } = deps({ allowed: true });

    await service.requestFor({ slug: 'trace', user: USER });

    /*
     * Same promise 4.2 made, one step earlier. A download counted for a
     * file we then failed to produce is a limit spent on nothing.
     */
    expect(stamp.mock.invocationCallOrder[0]).toBeLessThan(
      record.mock.invocationCallOrder[0] as number,
    );
  });

  it('counts nothing and mints nothing when stamping fails', async () => {
    const { service, record, signedDownloadUrl, stamp } = deps({
      allowed: true,
    });

    stamp.mockRejectedValueOnce(new Error('that is not a PDF'));

    await expect(
      service.requestFor({ slug: 'trace', user: USER }),
    ).rejects.toThrow('that is not a PDF');

    expect(record).not.toHaveBeenCalled();
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('serves a format it cannot stamp rather than refusing it', async () => {
    /*
     * epub is publishable today and pdf-lib cannot touch it. Refusing a
     * download that works now would be a worse answer than a weaker one.
     * This is a known gap, not a decision anyone should be happy with.
     */
    const { service, stamp, signedDownloadUrl } = deps({
      allowed: true,
      version: {
        id: 'ver-1',
        storageKey: 'workbooks/prod-1/ver-1/file.epub',
        versionLabel: '1.0',
      },
    });

    await service.requestFor({ slug: 'trace', user: USER });

    expect(stamp).not.toHaveBeenCalled();
    expect(signedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'workbooks/prod-1/ver-1/file.epub' }),
    );
  });
});

/*
 * The limits. Each test fixes the counts it cares about and leaves the rest
 * at zero, so a failure names which cap misfired rather than which fixture
 * drifted.
 */
describe('how many times', () => {
  it('lets the last allowed download through', async () => {
    const { service } = deps({
      downloadsOfProduct: DEFAULT_DOWNLOAD_LIMIT - 1,
    });

    const decision = await service.requestFor({ slug: 'trace', user: USER });

    expect(decision.status).toBe('ready');
  });

  it('refuses the one after that', async () => {
    const { service } = deps({ downloadsOfProduct: DEFAULT_DOWNLOAD_LIMIT });

    const decision = await service.requestFor({ slug: 'trace', user: USER });

    expect(decision).toEqual({
      status: 'limit-reached',
      scope: 'product',
      limit: DEFAULT_DOWNLOAD_LIMIT,
      /* Nothing to wait for: this one does not reopen on its own. */
      retryAfterSeconds: null,
    });
  });

  it("obeys the product's own limit over the default", async () => {
    const { service } = deps({
      product: { ...PRODUCT, downloadLimit: 2 },
      downloadsOfProduct: 2,
    });

    const decision = await service.requestFor({ slug: 'trace', user: USER });

    expect(decision).toMatchObject({ status: 'limit-reached', limit: 2 });
  });

  it('counts for all time, not for a window', async () => {
    const { service, countSince } = deps({});

    await service.requestFor({ slug: 'trace', user: USER });

    /*
     * The absence of `since` IS the assertion. Five downloads per purchase
     * means five, not five per day: a window here would quietly hand every
     * buyer unlimited downloads, one window at a time.
     */
    expect(countSince).toHaveBeenCalledWith({
      userId: USER_ID,
      productId: PRODUCT.id,
    });
  });

  it('refuses when the account has had too many this hour', async () => {
    const { service } = deps({
      downloadsThisHour: HOURLY_DOWNLOAD_LIMIT,
      oldestThisHour: new Date(ISSUED_AT.getTime() - 50 * 60 * 1000),
    });

    const decision = await service.requestFor({ slug: 'trace', user: USER });

    expect(decision).toEqual({
      status: 'limit-reached',
      scope: 'hourly',
      limit: HOURLY_DOWNLOAD_LIMIT,
      /* The oldest event was 50 minutes ago, so the window reopens in 10. */
      retryAfterSeconds: 10 * 60,
    });
  });

  it('asks about the last hour, measured from now', async () => {
    const { service, countForUserSince } = deps({});

    await service.requestFor({ slug: 'trace', user: USER });

    expect(countForUserSince).toHaveBeenCalledWith({
      userId: USER_ID,
      since: new Date(ISSUED_AT.getTime() - 60 * 60 * 1000),
    });
  });

  it('names the lasting refusal when both caps are hit', async () => {
    const { service } = deps({
      downloadsOfProduct: DEFAULT_DOWNLOAD_LIMIT,
      downloadsThisHour: HOURLY_DOWNLOAD_LIMIT,
      oldestThisHour: new Date(ISSUED_AT.getTime() - 1000),
    });

    const decision = await service.requestFor({ slug: 'trace', user: USER });

    /*
     * Both are true, and the customer is told the one that will still be
     * true in an hour. "Try again shortly" would be a lie here.
     */
    expect(decision).toMatchObject({ scope: 'product' });
  });

  it('does no work for a request it refuses', async () => {
    const { service, record, signedDownloadUrl, get, put, stamp } = deps({
      downloadsOfProduct: DEFAULT_DOWNLOAD_LIMIT,
    });

    await service.requestFor({ slug: 'trace', user: USER });

    /*
     * A refused download is not a download: it must not be counted, which
     * would make the limit tighten every time somebody hit it. Nor should
     * it cost a storage read, a stamp or a signature.
     */
    expect(record).not.toHaveBeenCalled();
    expect(signedDownloadUrl).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(stamp).not.toHaveBeenCalled();
  });

  it('refuses a stranger before it counts anything', async () => {
    const { service, countSince, countForUserSince } = deps({
      allowed: false,
      downloadsOfProduct: 99,
    });

    const decision = await service.requestFor({ slug: 'trace', user: USER });

    /*
     * Order matters for what the caller is told: somebody who never bought
     * it is 'not-entitled', not "over the limit", which would imply they
     * once had access.
     */
    expect(decision).toEqual({ status: 'denied', reason: 'not-entitled' });
    expect(countSince).not.toHaveBeenCalled();
    expect(countForUserSince).not.toHaveBeenCalled();
  });
});

/**
 * A release can carry more than a workbook and an answer sheet, so a
 * request may name one file by id. The id is the only thing the caller
 * supplies, which makes it the only thing they can forge - so what it is
 * checked against is the whole of this.
 */
describe('downloading one file of a release by id', () => {
  it('serves a file that belongs to the current release', async () => {
    const { service, signedDownloadUrl } = deps({});

    const decision = await service.requestFor({
      slug: 'trace',
      user: USER,
      fileId: EXTRA.id,
    });

    expect(decision.status).toBe('ready');
    expect(signedDownloadUrl).toHaveBeenCalledTimes(1);
  });

  /*
   * The important one. A file id from a superseded release, or from a
   * different workbook, must not be served to somebody holding an
   * entitlement for this product.
   */
  it('refuses a file that belongs to another release', async () => {
    const { service, signedDownloadUrl } = deps({
      file: { ...EXTRA, versionId: 'ver-from-somewhere-else' },
    });

    const decision = await service.requestFor({
      slug: 'trace',
      user: USER,
      fileId: EXTRA.id,
    });

    expect(decision.status).toBe('unpublished');
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('refuses an id that matches no file', async () => {
    const { service, signedDownloadUrl } = deps({ file: null });

    const decision = await service.requestFor({
      slug: 'trace',
      user: USER,
      fileId: EXTRA.id,
    });

    expect(decision.status).toBe('unpublished');
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  /* Naming a file does not get anybody past the paywall. */
  it('still refuses somebody with no entitlement', async () => {
    const { service, signedDownloadUrl } = deps({ allowed: false });

    const decision = await service.requestFor({
      slug: 'trace',
      user: USER,
      fileId: EXTRA.id,
    });

    expect(decision.status).toBe('denied');
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('still refuses a visitor who is not signed in', async () => {
    const { service } = deps({});

    const decision = await service.requestFor({
      slug: 'trace',
      user: null,
      fileId: EXTRA.id,
    });

    expect(decision.status).toBe('unauthenticated');
  });

  /* And it is counted, like every other file that leaves us. */
  it('counts against the download limit', async () => {
    const { service, record } = deps({});

    await service.requestFor({ slug: 'trace', user: USER, fileId: EXTRA.id });

    expect(record).toHaveBeenCalledWith({
      userId: USER.id,
      productId: 'prod-1',
      versionId: 'ver-1',
    });
  });

  /*
   * Each extra stamps to its own key. Sharing one would hand back the
   * first extra somebody downloaded in place of every other.
   */
  it('stamps each extra to a key of its own', async () => {
    const { service, put } = deps({});

    await service.requestFor({ slug: 'trace', user: USER, fileId: EXTRA.id });

    const written = put.mock.calls.at(0)?.at(0);
    expect(written?.key).toContain(`-file-${EXTRA.id}`);
    expect(written?.key).not.toBe(STAMPED_KEY);
  });

  it('names the download after the file staff uploaded', async () => {
    const { service, signedDownloadUrl } = deps({});

    await service.requestFor({ slug: 'trace', user: USER, fileId: EXTRA.id });

    const signed = signedDownloadUrl.mock.calls.at(0)?.at(0);
    expect(signed?.filename).toContain('lab-files');
  });
});
