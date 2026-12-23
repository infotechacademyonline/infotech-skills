/**
 * version-files.integration.test.ts
 * The files that make up a release, against real PostgreSQL.
 *
 * A real database earns its keep three times here. The reorder is one
 * UPDATE with a CASE over uuids, which either works or does not and
 * cannot be judged by reading it. The "one workbook per release" rule
 * is a partial unique index, so only Postgres can be asked whether it
 * holds. And the sort order of a newly added file is read and written
 * in the same transaction, which is the part that decides whether two
 * staff adding a file at once end up with two files in one place.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { products, productVersionFiles, productVersions } from '@/db/schema';
import {
  createVersionFilesRepository,
  VersionFileError,
} from './version-files.repository';
import { createVersionsRepository } from './versions.repository';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-vf-';

class Rollback extends Error {}

describeIfDb('the files in a release - against real Postgres', () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    const client = createDbClient(DATABASE_URL as string);
    db = client.db;
    close = () => client.sql.end();
  });

  afterAll(async () => {
    await close();
  });

  async function inSnapshot(fn: (tx: Db) => Promise<void>): Promise<void> {
    try {
      await db.transaction(async (tx) => {
        await fn(tx as unknown as Db);
        throw new Rollback();
      });
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  }

  /** A product, a release, and the workbook every release has. */
  async function makeRelease(
    tx: Db,
    tag: string,
  ): Promise<{ versionId: string; workbookId: string }> {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        type: 'pdf',
        status: 'published',
      })
      .returning({ id: products.id });

    const [version] = await tx
      .insert(productVersions)
      .values({
        productId: (product as { id: string }).id,
        versionLabel: '1.0',
        storageKey: `workbooks/${tag}/file.pdf`,
        fileSizeBytes: 1024,
        isCurrent: true,
      })
      .returning({ id: productVersions.id });

    const versionId = (version as { id: string }).id;

    const [workbook] = await tx
      .insert(productVersionFiles)
      .values({
        versionId,
        role: 'workbook',
        storageKey: `workbooks/${tag}/file.pdf`,
        filename: 'workbook.pdf',
        fileSizeBytes: 1024,
        audience: 'buyers_and_members',
        sortOrder: 0,
      })
      .returning({ id: productVersionFiles.id });

    return { versionId, workbookId: (workbook as { id: string }).id };
  }

  const extra = (versionId: string, label: string, key: string) => ({
    id: crypto.randomUUID(),
    versionId,
    label,
    storageKey: key,
    filename: `${label}.pdf`,
    fileSizeBytes: 2048,
    audience: 'buyers_only' as const,
  });

  describe('adding an extra', () => {
    it('appends after what is already there', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'append');
        const files = createVersionFilesRepository(tx);

        const first = await files.addExtra(
          extra(versionId, 'Lab files', 'extras/a.pdf'),
        );
        const second = await files.addExtra(
          extra(versionId, 'Template', 'extras/b.pdf'),
        );

        expect(first.sortOrder).toBe(1);
        expect(second.sortOrder).toBe(2);
      });
    });

    it('is always an extra, whatever it is called', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'role');
        const files = createVersionFilesRepository(tx);

        const added = await files.addExtra(
          extra(versionId, 'Answer sheet', 'extras/c.pdf'),
        );

        expect(added.role).toBe('extra');
      });
    });

    it('takes the id it was given, which the storage key is built from', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'own-id');
        const files = createVersionFilesRepository(tx);
        const input = extra(versionId, 'Lab files', 'extras/id.pdf');

        const added = await files.addExtra(input);

        expect(added.id).toBe(input.id);
      });
    });

    it('keeps the label and the audience it was given', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'label');
        const files = createVersionFilesRepository(tx);

        const added = await files.addExtra({
          ...extra(versionId, 'Bonus chapter', 'extras/d.pdf'),
          audience: 'buyers_and_members',
        });

        expect(added.label).toBe('Bonus chapter');
        expect(added.audience).toBe('buyers_and_members');
      });
    });
  });

  describe('the order buyers receive them in', () => {
    it('lists by sort order', async () => {
      await inSnapshot(async (tx) => {
        const { versionId, workbookId } = await makeRelease(tx, 'list');
        const files = createVersionFilesRepository(tx);
        const a = await files.addExtra(extra(versionId, 'A', 'extras/la.pdf'));
        const b = await files.addExtra(extra(versionId, 'B', 'extras/lb.pdf'));

        const listed = await files.listForVersion(versionId);

        expect(listed.map((f) => f.id)).toEqual([workbookId, a.id, b.id]);
      });
    });

    /* The one statement with a CASE over uuids: it works or it does not. */
    it('puts them in the order it is given', async () => {
      await inSnapshot(async (tx) => {
        const { versionId, workbookId } = await makeRelease(tx, 'reorder');
        const files = createVersionFilesRepository(tx);
        const a = await files.addExtra(extra(versionId, 'A', 'extras/ra.pdf'));
        const b = await files.addExtra(extra(versionId, 'B', 'extras/rb.pdf'));

        await files.reorder(versionId, [b.id, workbookId, a.id]);

        const listed = await files.listForVersion(versionId);
        expect(listed.map((f) => f.id)).toEqual([b.id, workbookId, a.id]);
        expect(listed.map((f) => f.sortOrder)).toEqual([0, 1, 2]);
      });
    });

    it('refuses a list that is missing a file', async () => {
      await inSnapshot(async (tx) => {
        const { versionId, workbookId } = await makeRelease(tx, 'short');
        const files = createVersionFilesRepository(tx);
        await files.addExtra(extra(versionId, 'A', 'extras/sa.pdf'));

        await expect(
          files.reorder(versionId, [workbookId]),
        ).rejects.toBeInstanceOf(VersionFileError);
      });
    });

    it('refuses a file from another release', async () => {
      await inSnapshot(async (tx) => {
        const mine = await makeRelease(tx, 'mine');
        const theirs = await makeRelease(tx, 'theirs');
        const files = createVersionFilesRepository(tx);

        await expect(
          files.reorder(mine.versionId, [mine.workbookId, theirs.workbookId]),
        ).rejects.toBeInstanceOf(VersionFileError);
      });
    });

    /* A rejected reorder must leave the order exactly as it was. */
    it('moves nothing when it refuses', async () => {
      await inSnapshot(async (tx) => {
        const { versionId, workbookId } = await makeRelease(tx, 'intact');
        const files = createVersionFilesRepository(tx);
        const a = await files.addExtra(extra(versionId, 'A', 'extras/ia.pdf'));

        await expect(files.reorder(versionId, [a.id])).rejects.toThrow();

        const listed = await files.listForVersion(versionId);
        expect(listed.map((f) => f.id)).toEqual([workbookId, a.id]);
      });
    });
  });

  describe('removing one', () => {
    it('refuses the main workbook', async () => {
      await inSnapshot(async (tx) => {
        const { workbookId, versionId } = await makeRelease(tx, 'keep');
        const files = createVersionFilesRepository(tx);

        await expect(files.remove(workbookId)).rejects.toBeInstanceOf(
          VersionFileError,
        );

        expect(await files.listForVersion(versionId)).toHaveLength(1);
      });
    });

    it('removes an extra', async () => {
      await inSnapshot(async (tx) => {
        const { versionId, workbookId } = await makeRelease(tx, 'drop');
        const files = createVersionFilesRepository(tx);
        const a = await files.addExtra(extra(versionId, 'A', 'extras/da.pdf'));

        await files.remove(a.id);

        const listed = await files.listForVersion(versionId);
        expect(listed.map((f) => f.id)).toEqual([workbookId]);
      });
    });

    it('says so when it is already gone', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'twice');
        const files = createVersionFilesRepository(tx);
        const a = await files.addExtra(extra(versionId, 'A', 'extras/ta.pdf'));

        await files.remove(a.id);

        await expect(files.remove(a.id)).rejects.toBeInstanceOf(
          VersionFileError,
        );
      });
    });
  });

  describe('who gets it', () => {
    it('changes the audience of one file only', async () => {
      await inSnapshot(async (tx) => {
        const { versionId, workbookId } = await makeRelease(tx, 'aud');
        const files = createVersionFilesRepository(tx);
        const a = await files.addExtra(extra(versionId, 'A', 'extras/aa.pdf'));

        await files.setAudience(a.id, 'buyers_and_members');

        const listed = await files.listForVersion(versionId);
        const byId = new Map(listed.map((f) => [f.id, f.audience]));
        expect(byId.get(a.id)).toBe('buyers_and_members');
        expect(byId.get(workbookId)).toBe('buyers_and_members');

        await files.setAudience(workbookId, 'buyers_only');
        const after = await files.listForVersion(versionId);
        expect(new Map(after.map((f) => [f.id, f.audience])).get(a.id)).toBe(
          'buyers_and_members',
        );
      });
    });
  });

  /*
   * The partial unique index. Only Postgres can answer this, and the
   * whole "one workbook, one answer sheet, many extras" shape rests on
   * it rather than on anything in this repository.
   */
  describe('the database’s own rules', () => {
    it('allows only one workbook per release', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'dupe-wb');

        await expect(
          tx.insert(productVersionFiles).values({
            versionId,
            role: 'workbook',
            storageKey: 'workbooks/dupe/second.pdf',
            filename: 'second.pdf',
            audience: 'buyers_and_members',
            sortOrder: 5,
          }),
        ).rejects.toThrow();
      });
    });

    it('allows as many extras as staff like', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'many');
        const files = createVersionFilesRepository(tx);

        for (const n of [1, 2, 3, 4]) {
          await files.addExtra(
            extra(versionId, `Extra ${n}`, `extras/m${n}.pdf`),
          );
        }

        expect(await files.listForVersion(versionId)).toHaveLength(5);
      });
    });

    it('takes its files with it when a release is deleted', async () => {
      await inSnapshot(async (tx) => {
        const { versionId } = await makeRelease(tx, 'cascade');
        const files = createVersionFilesRepository(tx);
        await files.addExtra(extra(versionId, 'A', 'extras/ca.pdf'));

        await tx
          .delete(productVersions)
          .where(eq(productVersions.id, versionId));

        expect(await files.listForVersion(versionId)).toHaveLength(0);
      });
    });
  });

  /*
   * The table was introduced with a backfill and then left with nothing
   * writing to it, so every release uploaded afterwards would have been
   * missing from it - a table that looks complete and describes only the
   * past. These cases are what keep it true.
   */
  describe('a new release writes its own files', () => {
    async function makeProduct(tx: Db, tag: string): Promise<string> {
      const [product] = await tx
        .insert(products)
        .values({
          slug: `${PREFIX}${tag}`,
          title: `${PREFIX}${tag}`,
          level: 'all_levels',
          type: 'pdf',
          status: 'published',
        })
        .returning({ id: products.id });

      return (product as { id: string }).id;
    }

    const release = (productId: string, id: string) => ({
      id,
      productId,
      versionLabel: '1.0',
      storageKey: `workbooks/${productId}/${id}/file.pdf`,
      filename: 'the-workbook.pdf',
      fileSizeBytes: 4096,
      checksumSha256: 'a'.repeat(64),
      pageCount: 12,
      makeCurrent: true,
    });

    it('records the workbook as a file row', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'new-release');
        const versions = createVersionsRepository(tx);
        const id = await versions.nextId();

        await versions.create(release(productId, id));

        const listed =
          await createVersionFilesRepository(tx).listForVersion(id);

        expect(listed).toHaveLength(1);
        expect(listed.at(0)).toMatchObject({
          role: 'workbook',
          /* The name staff uploaded, not the key's "file.pdf". */
          filename: 'the-workbook.pdf',
          audience: 'buyers_and_members',
          sortOrder: 0,
          pageCount: 12,
        });
      });
    });

    it('records an answer sheet as a second row, for buyers only', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'with-answers');
        const versions = createVersionsRepository(tx);
        const id = await versions.nextId();

        await versions.create({
          ...release(productId, id),
          answerSheetStorageKey: `workbooks/${productId}/${id}/answer-sheet.pdf`,
          answerSheetFilename: 'answers.pdf',
          answerSheetFileSizeBytes: 2048,
          answerSheetPageCount: 4,
        });

        const listed =
          await createVersionFilesRepository(tx).listForVersion(id);

        expect(listed.map((f) => f.role)).toEqual(['workbook', 'answer_sheet']);
        expect(listed.at(1)).toMatchObject({
          filename: 'answers.pdf',
          /* Members read online; the answer sheet is why that split exists. */
          audience: 'buyers_only',
          sortOrder: 1,
        });
      });
    });

    it('writes no answer-sheet row when there is no answer sheet', async () => {
      await inSnapshot(async (tx) => {
        const productId = await makeProduct(tx, 'no-answers');
        const versions = createVersionsRepository(tx);
        const id = await versions.nextId();

        await versions.create(release(productId, id));

        const listed =
          await createVersionFilesRepository(tx).listForVersion(id);

        expect(listed.some((f) => f.role === 'answer_sheet')).toBe(false);
      });
    });
  });
});
