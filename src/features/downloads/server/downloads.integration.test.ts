/**
 * downloads.integration.test.ts
 * The paywall, the bucket and the database, all at once.
 *
 * The unit tests next door prove the decision table with fakes, and they
 * are the ones that will catch a mistake in the logic. This file proves the
 * three things a fake cannot:
 *
 *   1. the entitlement query really answers for a real row, including the
 *      access level and the revoked_at filter;
 *   2. the signed URL really fetches the real bytes;
 *   3. revoking really takes the file away.
 *
 * (3) is the one worth the setup cost. A refund revokes an entitlement, and
 * until now that meant a row vanishing from a library page. Here it means a
 * file that can no longer be fetched - which is what a customer, or a card
 * issuer arguing a chargeback, actually cares about.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { downloadEvents, products, users } from '@/db/schema';
import { createEntitlementsRepository } from '@/features/entitlements/server/entitlements.repository';
import { createEntitlementsService } from '@/features/entitlements/server/entitlements.service';
import { stampPdf } from '@/features/stamping/stamp';
import { createS3Storage } from '@/features/storage/server/s3.adapter';
import type { StoragePort } from '@/features/storage/server/storage.port';
import { createProductsForVersions } from '@/features/versions/server/products.lookup';
import { createVersionsRepository } from '@/features/versions/server/versions.repository';
import { createVersionsService } from '@/features/versions/server/versions.service';
import { drawnTextCount } from '../../../../tests/support/pdf-text';
import { createDownloadsRepository } from './downloads.repository';
import { createDownloadsService } from './downloads.service';
import { createProductsForDownloads } from './products.lookup';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

function fromEnv(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? fallback : value;
}

const DATABASE_URL = process.env.DATABASE_URL;
const SLUG = 'zz-dl-workbook';
const EMAIL = 'zz-dl@example.test';

let connection: ReturnType<typeof createDbClient> | undefined;
let db: Db;
let storage: StoragePort;
let service: ReturnType<typeof createDownloadsService>;
let entitlements: ReturnType<typeof createEntitlementsService>;
let events: ReturnType<typeof createDownloadsRepository>;

/** The signed-in person, as `requestFor` wants them. */
/** Two pages, so "a footer on every page" means something. */
async function aRealPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([842, 595]);
  return pdf.save();
}

function downloader() {
  return { id: userId, name: 'ZZ Downloads', email: EMAIL };
}
let userId: string;
let productId: string;
let publishedChecksum: string | null;

describe.skipIf(!DATABASE_URL)('downloading a workbook', () => {
  beforeAll(async () => {
    connection = createDbClient(DATABASE_URL as string, { max: 4 });
    db = connection.db;

    storage = createS3Storage({
      bucket: fromEnv('S3_BUCKET', 'isk-workbooks'),
      region: fromEnv('S3_REGION', 'us-east-1'),
      accessKeyId: fromEnv('S3_ACCESS_KEY_ID', 'test'),
      secretAccessKey: fromEnv('S3_SECRET_ACCESS_KEY', 'test'),
      endpoint: fromEnv('S3_ENDPOINT', 'http://localhost:4566'),
    });

    entitlements = createEntitlementsService(createEntitlementsRepository(db));
    events = createDownloadsRepository(db);

    service = createDownloadsService({
      products: createProductsForDownloads(db),
      versions: createVersionsRepository(db),
      entitlements,
      storage,
      /* The real stamper, not a fake. The point of this file is that the
         bytes a customer receives are the bytes we think they are. */
      stamping: { stamp: stampPdf },
      events,
    });

    /*
     * Fresh fixtures, and the ORDER is a thing the schema taught us.
     *
     * The user goes first. `entitlements.product_id` has NO cascade, so a
     * product somebody is entitled to cannot be deleted at all - which is
     * the schema refusing to let a hard delete quietly strip paying
     * customers of what they bought. Deleting the user cascades their
     * entitlements away, and only then will the product go.
     */
    await db.delete(users).where(eq(users.email, EMAIL));
    await db.delete(products).where(inArray(products.slug, [SLUG]));

    const [product] = await db
      .insert(products)
      .values({
        slug: SLUG,
        title: 'ZZ Downloads Workbook',
        level: 'beginner',
        status: 'published',
        /*
         * Raised well above the default of five because the other tests in
         * this file download this workbook repeatedly, and 4.4's cap would
         * otherwise start refusing them part-way down the file - a failure
         * that would point at whichever test ran sixth rather than at the
         * limit. The cap gets its own fixtures, below.
         */
        downloadLimit: 50,
      })
      .returning({ id: products.id });

    productId = product?.id as string;

    const [user] = await db
      .insert(users)
      .values({ email: EMAIL, name: 'ZZ Downloads', emailVerified: true })
      .returning({ id: users.id });

    userId = user?.id as string;

    /* A real file, published through the real service. */
    const published = await createVersionsService({
      repository: createVersionsRepository(db),
      products: createProductsForVersions(db),
      storage,
      /* No page rendering: these tests are about downloads, and real
         rendering is ~2.4s a page. 4.5's own tests cover that. */
      pages: { build: async () => [], save: async () => undefined },
    }).publish({
      productSlug: SLUG,
      versionLabel: '1.0',
      /*
       * A REAL two-page PDF, not the `%PDF-1.4\n%%EOF` stub this fixture
       * used until 4.3. The stub passed the magic-number check and could
       * be stored and redirected to, so nothing caught it - until
       * stamping had to parse the thing, and pdf-lib threw. A fixture
       * that cannot survive what production does to it is not a fixture.
       */
      body: await aRealPdf(),
      filename: 'workbook.pdf',
      makeCurrent: true,
    });

    publishedChecksum = published.checksumSha256;
  }, 30_000);

  afterAll(async () => {
    if (connection) {
      /* User first, then product. See the note in beforeAll. */
      await db.delete(users).where(eq(users.email, EMAIL));
      await db.delete(products).where(inArray(products.slug, [SLUG]));
      await connection.sql.end();
    }
  });

  it('refuses before the purchase, and the bytes arrive after it', async () => {
    /*
     * Both halves in one test on purpose: the same user and the same
     * workbook, with nothing changing except the entitlement. That is the
     * only way to show the entitlement is what decided it.
     */
    const before = await service.requestFor({ slug: SLUG, user: downloader() });

    expect(before).toEqual({ status: 'denied', reason: 'not-entitled' });

    await entitlements.grant({
      userId,
      productId,
      access: 'download',
      source: 'manual',
    });

    const after = await service.requestFor({ slug: SLUG, user: downloader() });

    expect(after.status).toBe('ready');

    if (after.status !== 'ready') return;

    const response = await fetch(after.url);
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(response.status).toBe(200);

    /*
     * NOT the published checksum, and that is the whole of 4.3. Until
     * stamping, this assertion read `toBe(publishedChecksum)` - the
     * customer received the master unchanged. They must now receive a
     * copy made for them.
     */
    expect(createHash('sha256').update(bytes).digest('hex')).not.toBe(
      publishedChecksum,
    );

    /* Their name, on both pages, in the file that actually arrived. */
    expect(drawnTextCount(bytes, 'Licensed to ZZ Downloads')).toBe(2);

    /* And the link was to the stamped object, never to the master. */
    expect(after.url).toContain('/stamped/');
  }, 30_000);

  it('counts what it served, with the version', async () => {
    const rows = await db
      .select({ versionId: downloadEvents.versionId })
      .from(downloadEvents)
      .where(eq(downloadEvents.productId, productId));

    /* One row for the successful request above; the refusal counted nothing. */
    expect(rows).toHaveLength(1);

    const since = new Date(Date.now() - 60_000);

    expect(await events.countSince({ userId, productId, since })).toBe(1);

    /* A different window must not see it. */
    const future = new Date(Date.now() + 60_000);

    expect(await events.countSince({ userId, productId, since: future })).toBe(
      0,
    );
  }, 20_000);

  /*
   * After the counting test, deliberately. These tests share one
   * database and run in order, so a test that downloads twice changes
   * what a test that counts downloads sees - which is exactly how this
   * one failed when it was written above instead of below.
   */
  it('does not stamp a second time for the same person and version', async () => {
    const first = await service.requestFor({ slug: SLUG, user: downloader() });
    const second = await service.requestFor({ slug: SLUG, user: downloader() });

    expect(first.status).toBe('ready');
    expect(second.status).toBe('ready');

    if (first.status !== 'ready' || second.status !== 'ready') return;

    const a = new Uint8Array(await (await fetch(first.url)).arrayBuffer());
    const b = new Uint8Array(await (await fetch(second.url)).arrayBuffer());

    /*
     * Identical bytes. Re-stamping would also produce identical bytes -
     * `stampPdf` is deterministic - so this cannot prove the copy was
     * reused. What it does prove is the property a customer notices: the
     * file they get is the same one every time, so a checksum they took
     * yesterday still matches today.
     */
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  }, 30_000);

  it('takes the file away when the entitlement is revoked', async () => {
    /*
     * What a refund now means. 3.4 revokes an entitlement; this is the
     * consequence that a customer - or a card issuer - can observe.
     */
    const revoked = await entitlements.revoke(userId, productId);

    expect(revoked).toBeGreaterThan(0);

    expect(
      await service.requestFor({ slug: SLUG, user: downloader() }),
    ).toEqual({
      status: 'denied',
      reason: 'not-entitled',
    });
  }, 20_000);

  it('refuses read-online access on its own', async () => {
    /*
     * The two access levels, proved against the real query rather than a
     * fake that returns what it was told. A member who may read a workbook
     * in the browser holds a genuine entitlement row for it - and must
     * still not get the file.
     */
    await entitlements.grant({
      userId,
      productId,
      access: 'read_online',
      source: 'membership',
    });

    expect(
      await service.requestFor({ slug: SLUG, user: downloader() }),
    ).toEqual({
      status: 'denied',
      reason: 'not-entitled',
    });
  }, 20_000);

  it('refuses a slug that does not exist', async () => {
    expect(
      await service.requestFor({ slug: 'zz-dl-nobody', user: downloader() }),
    ).toMatchObject({ status: 'denied' });
  });

  it('refuses a visitor who is not signed in', async () => {
    expect(await service.requestFor({ slug: SLUG, user: null })).toEqual({
      status: 'unauthenticated',
    });
  });

  /*
   * The cap, against real rows. Its own product and its own buyer, so that
   * nothing above can push it over and it cannot push anything above over.
   */
  it('stops at the limit, and the refusal is not itself counted', async () => {
    const cappedEmail = 'zz-dl-capped@example.test';
    const cappedSlug = 'zz-dl-capped';

    await db.delete(users).where(eq(users.email, cappedEmail));
    await db.delete(products).where(inArray(products.slug, [cappedSlug]));

    const [cappedProduct] = await db
      .insert(products)
      .values({
        slug: cappedSlug,
        title: 'ZZ Capped Workbook',
        level: 'beginner',
        status: 'published',
        /* One download, so the second call is the one under test. */
        downloadLimit: 1,
      })
      .returning({ id: products.id });

    const [cappedUser] = await db
      .insert(users)
      .values({
        email: cappedEmail,
        name: 'ZZ Capped',
        emailVerified: true,
      })
      .returning({ id: users.id });

    const cappedUserId = cappedUser?.id as string;

    try {
      await createVersionsService({
        repository: createVersionsRepository(db),
        products: createProductsForVersions(db),
        storage,
        /* No page rendering: these tests are about downloads, and real
         rendering is ~2.4s a page. 4.5's own tests cover that. */
        pages: { build: async () => [], save: async () => undefined },
      }).publish({
        productSlug: cappedSlug,
        versionLabel: '1.0',
        body: await aRealPdf(),
        filename: 'capped.pdf',
        makeCurrent: true,
      });

      await entitlements.grant({
        userId: cappedUserId,
        productId: cappedProduct?.id as string,
        access: 'download',
        source: 'manual',
      });

      const buyer = {
        id: cappedUserId,
        name: 'ZZ Capped',
        email: cappedEmail,
      };

      const first = await service.requestFor({ slug: cappedSlug, user: buyer });
      const second = await service.requestFor({
        slug: cappedSlug,
        user: buyer,
      });

      expect(first.status).toBe('ready');
      expect(second).toEqual({
        status: 'limit-reached',
        scope: 'product',
        limit: 1,
        retryAfterSeconds: null,
      });

      /*
       * One event, not two. A refusal that recorded itself would make the
       * limit tighten every time somebody hit it, so a customer who clicked
       * once too often could never be given their allowance back by a
       * support reset - the resets would be eaten by their own retries.
       */
      const rows = await db
        .select()
        .from(downloadEvents)
        .where(eq(downloadEvents.userId, cappedUserId));

      expect(rows).toHaveLength(1);

      /*
       * And the shape the hourly cap depends on. `min(created_at)` is typed
       * as a Date, but a type is a claim about what the driver returns, not
       * a measurement of it - and the service calls `.getTime()` on this
       * value, which a string would survive typechecking and fail in
       * production.
       */
      const window = await events.countForUserSince({
        userId: cappedUserId,
        since: new Date(Date.now() - 60 * 60 * 1000),
      });

      expect(window.count).toBe(1);
      expect(window.oldestAt).toBeInstanceOf(Date);
      /* And it is the right instant, not merely the right type. */
      expect(window.oldestAt?.getTime()).toBe(rows[0]?.createdAt.getTime());
    } finally {
      await db.delete(users).where(eq(users.email, cappedEmail));
      await db.delete(products).where(inArray(products.slug, [cappedSlug]));
    }
  }, 30_000);
});
