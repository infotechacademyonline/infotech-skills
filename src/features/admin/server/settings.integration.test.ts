/**
 * settings.integration.test.ts
 * The store settings, against real Postgres.
 *
 * Two of these could not be written against a mock at all: that the
 * table refuses a second row, and that it refuses a nonsense download
 * limit. Both are enforced by constraints, and a constraint that is
 * never exercised is a comment with a syntax highlighter.
 */
import { existsSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { storeSettings } from '@/db/schema';
import { createStoreSettingsRepository } from './settings';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

let connection: ReturnType<typeof createDbClient> | undefined;
let db: Db;
let repository: ReturnType<typeof createStoreSettingsRepository>;

/** What the migration leaves behind, restored after each test. */
const ORIGINAL = {
  storeName: 'Infotech Skills',
  supportEmail: null,
  defaultDownloadLimit: 5,
  defaultStampDownloads: true,
};

describeIfDb('store settings', () => {
  beforeAll(() => {
    connection = createDbClient(DATABASE_URL as string);
    db = connection.db;
    repository = createStoreSettingsRepository(db);
  });

  afterAll(async () => {
    if (!connection) return;
    await repository.update(ORIGINAL);
    await connection.sql.end();
  });

  beforeEach(async () => {
    await repository.update(ORIGINAL);
  });

  it('is already there, so no screen has to create it', async () => {
    /*
     * The migration inserts the row. If it did not, every caller would
     * need a "no settings yet" branch, and the first save would be a
     * different code path from every later one.
     */
    const settings = await repository.get();
    expect(settings).toEqual(ORIGINAL);
  });

  it('keeps exactly one row, whatever anybody inserts', async () => {
    await expect(
      db.insert(storeSettings).values({ singleton: 1 }),
    ).rejects.toThrow();

    /*
     * And not by sneaking in under a different singleton either - that
     * is what the check constraint is for, and without it the unique
     * index alone would happily allow a second row numbered 2.
     */
    await expect(
      db.insert(storeSettings).values({ singleton: 2 }),
    ).rejects.toThrow();

    const [count] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(storeSettings);
    expect(count?.n).toBe(1);
  });

  it('saves what the screen sends', async () => {
    await repository.update({
      storeName: 'Infotech Academy',
      supportEmail: 'help@example.com',
      defaultDownloadLimit: 9,
      defaultStampDownloads: false,
    });

    expect(await repository.get()).toEqual({
      storeName: 'Infotech Academy',
      supportEmail: 'help@example.com',
      defaultDownloadLimit: 9,
      defaultStampDownloads: false,
    });
  });

  it('allows no support email, because having none is a real answer', async () => {
    await repository.update({ ...ORIGINAL, supportEmail: null });
    expect((await repository.get()).supportEmail).toBeNull();
  });

  it('refuses a download limit that is not a number of downloads', async () => {
    /*
     * Zero means "nobody can ever open what they paid for". The action
     * checks this too, but the constraint is what holds when a write
     * arrives from a script, a migration or a psql prompt.
     */
    await expect(
      repository.update({ ...ORIGINAL, defaultDownloadLimit: 0 }),
    ).rejects.toThrow();

    await expect(
      repository.update({ ...ORIGINAL, defaultDownloadLimit: -3 }),
    ).rejects.toThrow();
  });

  it('refuses a blank store name', async () => {
    /* It goes on every receipt, so an empty one is not a valid choice. */
    await expect(
      repository.update({ ...ORIGINAL, storeName: '   ' }),
    ).rejects.toThrow();
  });

  it('leaves the row intact when a bad write is refused', async () => {
    await expect(
      repository.update({ ...ORIGINAL, defaultDownloadLimit: 0 }),
    ).rejects.toThrow();

    /*
     * The point of the constraint: a refused write changes nothing,
     * rather than leaving the name updated and the limit not.
     */
    expect(await repository.get()).toEqual(ORIGINAL);
  });
});
