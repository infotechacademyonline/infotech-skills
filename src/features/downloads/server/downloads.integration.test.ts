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
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { downloadEvents, products, users } from '@/db/schema';
import { createEntitlementsRepository } from '@/features/entitlements/server/entitlements.repository';
import { createEntitlementsService } from '@/features/entitlements/server/entitlements.service';
import { createS3Storage } from '@/features/storage/server/s3.adapter';
import type { StoragePort } from '@/features/storage/server/storage.port';
import { createProductsForVersions } from '@/features/versions/server/products.lookup';
import { createVersionsRepository } from '@/features/versions/server/versions.repository';
import { createVersionsService } from '@/features/versions/server/versions.service';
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
    }).publish({
      productSlug: SLUG,
      versionLabel: '1.0',
      body: new TextEncoder().encode('%PDF-1.4\n% zz downloads\n%%EOF\n'),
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
    const before = await service.requestFor({ slug: SLUG, userId });

    expect(before).toEqual({ status: 'denied', reason: 'not-entitled' });

    await entitlements.grant({
      userId,
      productId,
      access: 'download',
      source: 'manual',
    });

    const after = await service.requestFor({ slug: SLUG, userId });

    expect(after.status).toBe('ready');

    if (after.status !== 'ready') return;

    const response = await fetch(after.url);
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(response.status).toBe(200);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      publishedChecksum,
    );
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

  it('takes the file away when the entitlement is revoked', async () => {
    /*
     * What a refund now means. 3.4 revokes an entitlement; this is the
     * consequence that a customer - or a card issuer - can observe.
     */
    const revoked = await entitlements.revoke(userId, productId);

    expect(revoked).toBeGreaterThan(0);

    expect(await service.requestFor({ slug: SLUG, userId })).toEqual({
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

    expect(await service.requestFor({ slug: SLUG, userId })).toEqual({
      status: 'denied',
      reason: 'not-entitled',
    });
  }, 20_000);

  it('refuses a slug that does not exist', async () => {
    expect(
      await service.requestFor({ slug: 'zz-dl-nobody', userId }),
    ).toMatchObject({ status: 'denied' });
  });

  it('refuses a visitor who is not signed in', async () => {
    expect(await service.requestFor({ slug: SLUG, userId: null })).toEqual({
      status: 'unauthenticated',
    });
  });
});
