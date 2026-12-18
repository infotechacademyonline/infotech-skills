/**
 * create-workbook.integration.test.ts
 * Creating a workbook from the New workbook screen, against real Postgres.
 *
 * A mock can show that createWorkbook was called with the right object.
 * It cannot show the two things worth knowing: that a workbook arrives
 * complete - price, compare-at and track together - or that a failure
 * part way through leaves nothing behind. The second one is why this is
 * a transaction, and a transaction is only ever really tested by a
 * database rolling one back.
 */
import { existsSync } from 'node:fs';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { prices, products, productTracks, tracks } from '@/db/schema';
import { createAdminProductsRepository } from './products';

/*
 * Each integration file loads this for itself, because vitest does not.
 * tests/setup/env.ts has already loaded .env.test by the time this runs,
 * and loadEnvFile does not overwrite, so this fills gaps rather than
 * pointing the suite at production.
 */
if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

const PREFIX = 'zz-new-wb';
const TRACK_SLUG = `${PREFIX}-track`;

let connection: ReturnType<typeof createDbClient> | undefined;
let db: Db;
let repository: ReturnType<typeof createAdminProductsRepository>;
let trackId: string;

/**
 * Every slug this file creates starts with PREFIX, which is what lets
 * cleanup find them by prefix rather than by keeping a list. A list only
 * holds the rows a run got as far as creating; a prefix also catches the
 * ones left behind by the run that crashed before it could tell anyone.
 */
function slugFor(name: string): string {
  return `${PREFIX}-${name}`;
}

const base = {
  type: 'pdf' as const,
  subtitle: 'A short summary',
  descriptionMd: '# What you will learn',
  level: 'intermediate' as const,
  isFree: false,
  membersIncluded: true,
  includesAnswerSheet: false,
  amountCents: 3900,
  compareAtCents: 5900,
  downloadLimit: 7,
  stampDownloads: true,
};

/**
 * Remove everything this file creates.
 *
 * Run before the fixtures as well as after them. A run that fails part
 * way through leaves rows behind, and the next run then fails in
 * beforeAll on a duplicate slug - which reports as "6 skipped" and looks
 * like the suite was never written rather than like a mess to clear up.
 *
 * The order is forced by the schema. prices has no ON DELETE CASCADE to
 * products, deliberately, because an order line points at the exact
 * price it was sold at; and the track cannot go until the rows pointing
 * at it do.
 */
async function wipe(): Promise<void> {
  const doomed = await db
    .select({ id: products.id })
    .from(products)
    .where(like(products.slug, `${PREFIX}%`));
  const ids = doomed.map((row) => row.id);
  if (ids.length > 0) {
    await db.delete(prices).where(inArray(prices.productId, ids));
    await db.delete(products).where(inArray(products.id, ids));
  }
  await db.delete(tracks).where(eq(tracks.slug, TRACK_SLUG));
}

describeIfDb('creating a workbook', () => {
  beforeAll(async () => {
    connection = createDbClient(DATABASE_URL as string);
    db = connection.db;
    repository = createAdminProductsRepository(db);

    await wipe();

    const [track] = await db
      .insert(tracks)
      .values({
        slug: TRACK_SLUG,
        name: 'ZZ Test Track',
        icon: 'shield',
        colourToken: 'accent-cyber',
      })
      .returning({ id: tracks.id });
    if (!track) throw new Error('fixture track was not created');
    trackId = track.id;
  });

  afterAll(async () => {
    if (!connection) return;
    await wipe();
    await connection.sql.end();
  });

  it('writes the whole workbook, not just the parts the old editor knew', async () => {
    const slug = slugFor('full');
    const created = await repository.createWorkbook({
      ...base,
      title: 'ZZ Full Workbook',
      slug,
      trackId,
    });

    const [row] = await db
      .select()
      .from(products)
      .where(eq(products.id, created.id));

    expect(row?.descriptionMd).toBe('# What you will learn');
    expect(row?.membersIncluded).toBe(true);
    expect(row?.downloadLimit).toBe(7);
    expect(row?.stampDownloads).toBe(true);

    /*
     * The screen has a Publish button, and this still has to be a draft.
     * Publishing runs the normal publish path afterwards so it goes
     * through the same checks and leaves the same audit entry as
     * publishing from anywhere else.
     */
    expect(row?.status).toBe('draft');
  });

  it('stores the was-price beside the price, on the same row', async () => {
    const slug = slugFor('compare-at');
    const created = await repository.createWorkbook({
      ...base,
      title: 'ZZ Compare At',
      slug,
      trackId,
    });

    const priceRows = await db
      .select()
      .from(prices)
      .where(eq(prices.productId, created.id));

    expect(priceRows).toHaveLength(1);
    expect(priceRows[0]?.amountCents).toBe(3900);
    expect(priceRows[0]?.compareAtCents).toBe(5900);
  });

  it('links the track, so the workbook has a cover colour and a filter', async () => {
    const slug = slugFor('track');
    const created = await repository.createWorkbook({
      ...base,
      title: 'ZZ Tracked',
      slug,
      trackId,
    });

    const links = await db
      .select()
      .from(productTracks)
      .where(eq(productTracks.productId, created.id));

    expect(links).toHaveLength(1);
    expect(links[0]?.trackId).toBe(trackId);
  });

  it('writes no price row for a free workbook', async () => {
    const slug = slugFor('free');
    const created = await repository.createWorkbook({
      ...base,
      title: 'ZZ Free',
      slug,
      trackId,
      isFree: true,
      amountCents: null,
      compareAtCents: null,
    });

    const priceRows = await db
      .select()
      .from(prices)
      .where(eq(prices.productId, created.id));

    /*
     * Not a row of zero. Free and "costs nothing" are different claims,
     * and the storefront reads the absence of a price to mean the first.
     */
    expect(priceRows).toHaveLength(0);
  });

  it('leaves nothing behind when part of the write fails', async () => {
    const slug = slugFor('rollback');

    /*
     * A track id that does not exist. The products insert succeeds, the
     * price insert succeeds, and the foreign key on product_tracks then
     * refuses - which is exactly the shape of failure a transaction is
     * for. Without one this would leave a workbook in the catalogue with
     * no track and no way for staff to tell it had half-saved.
     */
    await expect(
      repository.createWorkbook({
        ...base,
        title: 'ZZ Rollback',
        slug,
        trackId: '01a20000-0000-7000-8000-000000000000',
      }),
    ).rejects.toThrow();

    const rows = await db
      .select()
      .from(products)
      .where(eq(products.slug, slug));

    expect(rows).toHaveLength(0);
  });

  it('refuses a slug that is already taken', async () => {
    const slug = slugFor('duplicate');
    await repository.createWorkbook({
      ...base,
      title: 'ZZ First',
      slug,
      trackId,
    });

    await expect(
      repository.createWorkbook({
        ...base,
        title: 'ZZ Second',
        slug,
        trackId,
      }),
    ).rejects.toThrow();
  });
});
