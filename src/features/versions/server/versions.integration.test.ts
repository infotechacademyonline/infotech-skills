/**
 * versions.integration.test.ts
 * Publishing a workbook, against a real database AND a real bucket.
 *
 * Both at once on purpose. The whole design of this feature is an ORDER -
 * bytes first, row second - and an order between two systems is exactly the
 * thing a mock of either cannot test. The assertion that matters most is
 * that the sha-256 recorded in the database equals the sha-256 of the bytes
 * that come back out of the bucket, because that single equality is what
 * makes "we serve the file we published" a measurement rather than a hope.
 *
 * Isolation: fixtures are prefixed `zz-ver-` and nothing here touches a
 * product it did not create.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { products, productVersions } from '@/db/schema';
import { createS3Storage } from '@/features/storage/server/s3.adapter';
import type { StoragePort } from '@/features/storage/server/storage.port';
import { createProductsForVersions } from './products.lookup';
import { createVersionsRepository } from './versions.repository';
import { createVersionsService, VersionError } from './versions.service';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

/** Blank is not a value: `S3_BUCKET=` in a template is the empty string. */
function fromEnv(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? fallback : value;
}

const DATABASE_URL = process.env.DATABASE_URL;
const SLUG = 'zz-ver-workbook';
const OTHER_SLUG = 'zz-ver-other';

/* A real, minimal PDF: the magic number is checked, so a fake will not do. */
function pdf(body: string): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.4\n% ${body}\n%%EOF\n`);
}

let connection: ReturnType<typeof createDbClient> | undefined;
let db: Db;
let storage: StoragePort;
let service: ReturnType<typeof createVersionsService>;

describe.skipIf(!DATABASE_URL)('publishing a workbook version', () => {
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

    service = createVersionsService({
      repository: createVersionsRepository(db),
      products: createProductsForVersions(db),
      storage,
      /* No rendering for the shared service: the end-to-end page test
         below wires the real one, and these tests are about versions. */
      pages: { build: async () => [], save: async () => undefined },
    });

    await db.delete(products).where(inArray(products.slug, [SLUG, OTHER_SLUG]));

    await db.insert(products).values([
      {
        slug: SLUG,
        title: 'ZZ Versions Workbook',
        level: 'beginner',
        status: 'published',
      },
      {
        slug: OTHER_SLUG,
        title: 'ZZ Other Workbook',
        level: 'beginner',
        status: 'published',
      },
    ]);
  });

  afterAll(async () => {
    if (connection) {
      await db
        .delete(products)
        .where(inArray(products.slug, [SLUG, OTHER_SLUG]));
      await connection.sql.end();
    }
  });

  it('puts the bytes in the bucket and records them exactly', async () => {
    const body = pdf('the first release');

    const published = await service.publish({
      productSlug: SLUG,
      versionLabel: '1.0',
      body,
      filename: 'workbook.pdf',
      makeCurrent: true,
    });

    expect(published.isCurrent).toBe(true);
    expect(published.publishedAt).not.toBe(null);
    expect(published.fileSizeBytes).toBe(body.length);

    /* The object is really there, under the key the row claims. */
    expect(await storage.exists(published.storageKey)).toBe(true);

    /*
     * THE assertion of this file. Download through a signed URL - the same
     * path a customer will take - and hash what comes back. If this ever
     * fails, the catalogue is describing a file the bucket does not hold.
     */
    const url = await storage.signedDownloadUrl({
      key: published.storageKey,
      expiresInSeconds: 60,
    });
    const response = await fetch(url);
    const returned = new Uint8Array(await response.arrayBuffer());

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(createHash('sha256').update(returned).digest('hex')).toBe(
      published.checksumSha256,
    );
  }, 20_000);

  it('promotes a new release and demotes the old one, atomically', async () => {
    await service.publish({
      productSlug: OTHER_SLUG,
      versionLabel: '1.0',
      body: pdf('first'),
      filename: 'w.pdf',
      makeCurrent: true,
    });

    const second = await service.publish({
      productSlug: OTHER_SLUG,
      versionLabel: '2.0',
      body: pdf('second'),
      filename: 'w.pdf',
      makeCurrent: true,
    });

    const [product] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, OTHER_SLUG));

    const rows = await db
      .select({
        label: productVersions.versionLabel,
        isCurrent: productVersions.isCurrent,
      })
      .from(productVersions)
      .where(eq(productVersions.productId, product?.id as string));

    expect(rows).toHaveLength(2);

    /*
     * `product_versions_one_current_idx` is a PARTIAL unique index, so this
     * is not merely tidiness: inserting the second current row without
     * demoting the first would have been REFUSED by Postgres. One current
     * version is a database guarantee, and the transaction is what keeps
     * the window where there is none invisible.
     */
    expect(rows.filter((row) => row.isCurrent)).toHaveLength(1);
    expect(rows.find((row) => row.isCurrent)?.label).toBe('2.0');
    expect(second.isCurrent).toBe(true);
  }, 20_000);

  it('leaves a draft unpublished and leaves the current one alone', async () => {
    const draft = await service.publish({
      productSlug: SLUG,
      versionLabel: '1.1-draft',
      body: pdf('not for sale yet'),
      filename: 'w.pdf',
      makeCurrent: false,
    });

    /*
     * Bytes in the bucket, nothing offered to anybody. `published_at` null
     * is the difference between "uploaded" and "released", and the old
     * current version must still be the one a download serves.
     */
    expect(draft.isCurrent).toBe(false);
    expect(draft.publishedAt).toBe(null);
    expect(await storage.exists(draft.storageKey)).toBe(true);

    const [product] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, SLUG));

    const current = await createVersionsRepository(db).findCurrent(
      product?.id as string,
    );

    expect(current?.versionLabel).toBe('1.0');
  }, 20_000);

  describe('what it refuses, and before touching the bucket', () => {
    it('refuses an empty file', async () => {
      await expect(
        service.publish({
          productSlug: SLUG,
          versionLabel: 'x',
          body: new Uint8Array(),
          filename: 'w.pdf',
        }),
      ).rejects.toThrow(VersionError);
    });

    it('refuses a kind of file this store does not sell', async () => {
      await expect(
        service.publish({
          productSlug: SLUG,
          versionLabel: 'x',
          body: new TextEncoder().encode('<html></html>'),
          filename: 'notes.html',
        }),
      ).rejects.toThrow(/ISK-VER-415|publishes pdf/);
    });

    it('refuses a file named .pdf that does not begin like one', async () => {
      /*
       * The Word-document-saved-as-PDF case. Without this it reaches a
       * customer as "my download is corrupt", days later, with nothing to
       * point at.
       */
      await expect(
        service.publish({
          productSlug: SLUG,
          versionLabel: 'x',
          body: new TextEncoder().encode('PK\u0003\u0004 actually a zip'),
          filename: 'workbook.pdf',
        }),
      ).rejects.toThrow(/does not begin like one/);
    });

    it('refuses a slug no workbook has', async () => {
      await expect(
        service.publish({
          productSlug: 'zz-ver-nobody',
          versionLabel: '1.0',
          body: pdf('x'),
          filename: 'w.pdf',
        }),
      ).rejects.toThrow(/ISK-VER-404|No workbook/);
    });

    it('refuses a blank version label', async () => {
      await expect(
        service.publish({
          productSlug: SLUG,
          versionLabel: '   ',
          body: pdf('x'),
          filename: 'w.pdf',
        }),
      ).rejects.toThrow(/needs a label/);
    });
  });
  /*
   * The whole chain, once, for real: a genuine PDF through the genuine
   * renderer into the genuine bucket and the genuine tables. Everything
   * else in this file fakes the renderer to stay quick; this is the test
   * that would notice if the pieces stopped fitting together.
   */
  it('publishes a PDF as pages a reader could turn', async () => {
    const { PDFDocument, StandardFonts, rgb } = await import('@cantoo/pdf-lib');
    const { buildPages } = await import('@/features/reader/pages.builder');
    const { renderPages } = await import('@/features/reader/render');
    const { createPagesRepository } = await import(
      '@/features/reader/server/pages.repository'
    );

    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const words of ['Chain of custody', 'Containment steps']) {
      doc.addPage([595, 842]).drawText(words, {
        x: 40,
        y: 700,
        size: 20,
        font,
        color: rgb(0, 0, 0),
      });
    }
    const body = await doc.save();

    const pageRows = createPagesRepository(db);

    const withPages = createVersionsService({
      repository: createVersionsRepository(db),
      products: createProductsForVersions(db),
      storage,
      pages: {
        build: (input) => buildPages({ storage, render: renderPages }, input),
        save: async ({ versionId, pages }) => {
          await pageRows.createAll(
            pages.map((page) => ({ versionId, ...page })),
          );
        },
      },
    });

    const published = await withPages.publish({
      productSlug: SLUG,
      versionLabel: 'pages-1.0',
      body,
      filename: 'pages.pdf',
    });

    /* The count comes from what was rendered, not from what was claimed. */
    expect(published.pageCount).toBe(2);

    const rows = await pageRows.listForVersion(published.id);
    expect(rows.map((row) => row.pageNumber)).toEqual([1, 2]);
    /* A4 in points, fractionally - which is why the column is `real`. */
    expect(rows[0]?.widthPt).toBeCloseTo(595, 0);

    /* And the pictures are actually in the bucket, at the keys the reader
       will ask for. Four of them: two pages at two sizes. */
    for (const pageNumber of [1, 2]) {
      for (const size of ['reading', 'zoom']) {
        const key =
          `products/${published.productId}/versions/${published.id}` +
          `/pages/${pageNumber}-${size}.webp`;
        expect(await storage.exists(key)).toBe(true);
      }
    }
  }, 120_000);
});
