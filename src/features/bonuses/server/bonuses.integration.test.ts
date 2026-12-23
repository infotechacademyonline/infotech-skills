/**
 * bonuses.integration.test.ts
 * Free bonuses, against real PostgreSQL.
 *
 * A real database earns its keep here more than usual. Three of the
 * rules are constraints rather than code - exactly one source per
 * bonus, no workbook as its own bonus, one of each per workbook - and
 * only Postgres can be asked whether they hold. The worth of a store
 * workbook is a correlated subquery over price history, which either
 * picks the one active row or quietly multiplies the list. And the
 * reorder is one UPDATE with a CASE over uuids.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { bonusEbooks, prices, productBonuses, products } from '@/db/schema';
import {
  BonusError,
  createBonusesRepository,
  DEFAULT_BONUS_SETTINGS,
  type LibraryEbook,
} from './bonuses.repository';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-bonus-';

class Rollback extends Error {}

describeIfDb('free bonuses - against real Postgres', () => {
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

  async function makeProduct(
    tx: Db,
    tag: string,
    amountCents?: number,
  ): Promise<string> {
    const [row] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        type: 'pdf',
        status: 'published',
      })
      .returning({ id: products.id });

    const id = (row as { id: string }).id;

    if (amountCents !== undefined) {
      await tx.insert(prices).values({ productId: id, amountCents });
    }

    return id;
  }

  /*
   * The library is global - it is not scoped to a product, which is the
   * whole point of it. So a test that asserts on "the library" is
   * asserting about every row in the database, including whatever real
   * ebooks happen to exist on the machine running it. These cases
   * assert about THEIR rows, found by the fixture prefix.
   */
  async function myLibrary(repo: { library: () => Promise<LibraryEbook[]> }) {
    return (await repo.library()).filter((e) => e.title.startsWith(PREFIX));
  }

  async function makeEbook(
    tx: Db,
    tag: string,
    worthCents: number | null = 1900,
  ): Promise<string> {
    const [row] = await tx
      .insert(bonusEbooks)
      .values({
        title: `${PREFIX}${tag}`,
        oneLiner: 'What it helps with',
        worthCents,
        storageKey: `bonuses/${tag}.pdf`,
        filename: `${tag}.pdf`,
        fileSizeBytes: 1200,
      })
      .returning({ id: bonusEbooks.id });

    return (row as { id: string }).id;
  }

  describe('what the tab lists', () => {
    it('flattens an ebook and a store workbook into one list', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'host');
        const giftId = await makeProduct(tx, 'gift', 2400);
        const ebookId = await makeEbook(tx, 'cheat-sheet', 1900);

        await repo.attachEbook(productId, ebookId);
        await repo.attachProduct(productId, giftId);

        const listed = await repo.listForProduct(productId);

        expect(listed.map((b) => b.kind)).toEqual(['ebook', 'store_workbook']);
        expect(listed.at(0)).toMatchObject({
          title: `${PREFIX}cheat-sheet`,
          worthCents: 1900,
          filename: 'cheat-sheet.pdf',
          sortOrder: 0,
        });
        expect(listed.at(1)).toMatchObject({
          title: `${PREFIX}gift`,
          /* Its worth is its live price, not a copy kept here. */
          worthCents: 2400,
          sortOrder: 1,
        });
      });
    });

    it("takes a store workbook's worth from its ACTIVE price only", async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'host2');
        const giftId = await makeProduct(tx, 'gift2', 2400);

        /*
         * Price rows are append-only here: the old one is deactivated
         * rather than deleted, so a refund can still find what was
         * actually paid. The subquery has to ignore the dead rows, and
         * must not return the bonus twice because there are two.
         */
        await tx
          .update(prices)
          .set({ active: false })
          .where(eq(prices.productId, giftId));
        await tx.insert(prices).values({ productId: giftId, amountCents: 999 });

        await repo.attachProduct(productId, giftId);

        const listed = await repo.listForProduct(productId);

        expect(listed).toHaveLength(1);
        expect(listed.at(0)?.worthCents).toBe(999);
      });
    });

    it('reports a store workbook with no price as unpriced', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'host3');
        const giftId = await makeProduct(tx, 'gift3');

        await repo.attachProduct(productId, giftId);

        expect((await repo.listForProduct(productId)).at(0)?.worthCents).toBe(
          null,
        );
      });
    });

    it('keeps an unpriced ebook, because staff price it later', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'host4');
        const ebookId = await makeEbook(tx, 'unpriced', null);

        await repo.attachEbook(productId, ebookId);

        expect((await repo.listForProduct(productId)).at(0)?.worthCents).toBe(
          null,
        );
      });
    });

    it('counts the other workbooks an ebook is also on', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const first = await makeProduct(tx, 'first');
        const second = await makeProduct(tx, 'second');
        const third = await makeProduct(tx, 'third');
        const ebookId = await makeEbook(tx, 'shared');

        await repo.attachEbook(first, ebookId);
        await repo.attachEbook(second, ebookId);
        await repo.attachEbook(third, ebookId);

        /* Seen from `first`, two OTHERS have it - not three. */
        expect(
          (await repo.listForProduct(first)).at(0)?.alsoOnOtherProducts,
        ).toBe(2);
      });
    });

    it('counts nothing for an ebook used only here', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'only');
        const ebookId = await makeEbook(tx, 'lonely');

        await repo.attachEbook(productId, ebookId);

        expect(
          (await repo.listForProduct(productId)).at(0)?.alsoOnOtherProducts,
        ).toBe(0);
      });
    });
  });

  describe('what it refuses', () => {
    it('refuses a workbook as its own free bonus', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'self');

        await expect(repo.attachProduct(productId, productId)).rejects.toThrow(
          BonusError,
        );
      });
    });

    it('refuses the same ebook twice on one workbook', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'twice');
        const ebookId = await makeEbook(tx, 'dup');

        await repo.attachEbook(productId, ebookId);

        /* The partial unique index, not a check in code. */
        await expect(repo.attachEbook(productId, ebookId)).rejects.toThrow();
      });
    });

    it('refuses to remove a bonus from a workbook it is not on', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const mine = await makeProduct(tx, 'mine');
        const theirs = await makeProduct(tx, 'theirs');
        const ebookId = await makeEbook(tx, 'elsewhere');

        const bonusId = await repo.attachEbook(theirs, ebookId);

        await expect(repo.detach(mine, bonusId)).rejects.toThrow(BonusError);
        expect(await repo.listForProduct(theirs)).toHaveLength(1);
      });
    });

    it('refuses to delete a library ebook that is still a bonus', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'keeps');
        const ebookId = await makeEbook(tx, 'in-use');

        await repo.attachEbook(productId, ebookId);

        await expect(repo.deleteEbook(ebookId)).rejects.toThrow(BonusError);
      });
    });

    it('deletes a library ebook once nothing gives it away', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'released');
        const ebookId = await makeEbook(tx, 'free-again');

        const bonusId = await repo.attachEbook(productId, ebookId);
        await repo.detach(productId, bonusId);
        await repo.deleteEbook(ebookId);

        expect(await myLibrary(repo)).toHaveLength(0);
      });
    });

    it('never offers a workbook itself as something to give away', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'giveable');

        const offered = await repo.giveableProducts(productId);

        expect(offered.some((p) => p.id === productId)).toBe(false);
      });
    });
  });

  describe('the order buyers see', () => {
    it('appends each new bonus at the end', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'ordered');

        await repo.attachEbook(productId, await makeEbook(tx, 'a'));
        await repo.attachEbook(productId, await makeEbook(tx, 'b'));
        await repo.attachEbook(productId, await makeEbook(tx, 'c'));

        expect(
          (await repo.listForProduct(productId)).map((b) => b.sortOrder),
        ).toEqual([0, 1, 2]);
      });
    });

    it('rewrites every position in one statement', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'reorder');

        const a = await repo.attachEbook(productId, await makeEbook(tx, 'ra'));
        const b = await repo.attachEbook(productId, await makeEbook(tx, 'rb'));
        const c = await repo.attachEbook(productId, await makeEbook(tx, 'rc'));

        await repo.reorder(productId, [c, a, b]);

        expect((await repo.listForProduct(productId)).map((x) => x.id)).toEqual(
          [c, a, b],
        );
      });
    });

    it('refuses an order that leaves a bonus out', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'partial');

        const a = await repo.attachEbook(productId, await makeEbook(tx, 'pa'));
        await repo.attachEbook(productId, await makeEbook(tx, 'pb'));

        await expect(repo.reorder(productId, [a])).rejects.toThrow(BonusError);
      });
    });

    it("refuses an order naming another workbook's bonus", async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const mine = await makeProduct(tx, 'om');
        const theirs = await makeProduct(tx, 'ot');

        const a = await repo.attachEbook(mine, await makeEbook(tx, 'oa'));
        const b = await repo.attachEbook(theirs, await makeEbook(tx, 'ob'));

        await expect(repo.reorder(mine, [a, b])).rejects.toThrow(BonusError);
      });
    });

    it('moves nothing when it refuses', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'intact');

        const a = await repo.attachEbook(productId, await makeEbook(tx, 'ia'));
        const b = await repo.attachEbook(productId, await makeEbook(tx, 'ib'));

        await expect(repo.reorder(productId, [b])).rejects.toThrow(BonusError);

        expect((await repo.listForProduct(productId)).map((x) => x.id)).toEqual(
          [a, b],
        );
      });
    });
  });

  describe('the switches above the list', () => {
    it('gives a workbook that has none the defaults', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'defaults');

        expect(await repo.settingsFor(productId)).toEqual(
          DEFAULT_BONUS_SETTINGS,
        );
      });
    });

    it('creates the row on the first save', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'first-save');

        await repo.saveSettings(productId, { enabled: true });

        expect(await repo.settingsFor(productId)).toMatchObject({
          enabled: true,
          audience: 'buyers_only',
          showWorth: true,
        });
      });
    });

    it('leaves the switches it was not sent alone', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'partial-save');

        await repo.saveSettings(productId, {
          enabled: true,
          audience: 'buyers_and_members',
          showWorth: false,
        });

        /* One toggle posts on its own; the rest must not be reset. */
        await repo.saveSettings(productId, { revokeOnRefund: false });

        expect(await repo.settingsFor(productId)).toMatchObject({
          enabled: true,
          audience: 'buyers_and_members',
          showWorth: false,
          revokeOnRefund: false,
        });
      });
    });

    it('stores a real end date, and clearing it again', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'ends');
        const when = new Date('2027-03-01T00:00:00Z');

        await repo.saveSettings(productId, { endsAt: when });
        expect((await repo.settingsFor(productId)).endsAt).toEqual(when);

        await repo.saveSettings(productId, { endsAt: null });
        expect((await repo.settingsFor(productId)).endsAt).toBe(null);
      });
    });
  });

  describe('the library', () => {
    it('edits one ebook everywhere it is given away', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const first = await makeProduct(tx, 'lib1');
        const second = await makeProduct(tx, 'lib2');
        const ebookId = await makeEbook(tx, 'shared-edit', 1900);

        await repo.attachEbook(first, ebookId);
        await repo.attachEbook(second, ebookId);

        await repo.updateEbook(ebookId, {
          title: `${PREFIX}renamed`,
          worthCents: 4900,
        });

        for (const productId of [first, second]) {
          expect((await repo.listForProduct(productId)).at(0)).toMatchObject({
            title: `${PREFIX}renamed`,
            worthCents: 4900,
          });
        }
      });
    });

    it('can take a worth price back off an ebook', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const ebookId = await makeEbook(tx, 'depriced', 1900);

        await repo.updateEbook(ebookId, { worthCents: null });

        expect((await myLibrary(repo)).at(0)?.worthCents).toBe(null);
      });
    });

    it('leaves fields it was not sent alone', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const ebookId = await makeEbook(tx, 'keep-rest', 1900);

        await repo.updateEbook(ebookId, { title: `${PREFIX}new-title` });

        expect((await myLibrary(repo)).at(0)).toMatchObject({
          title: `${PREFIX}new-title`,
          oneLiner: 'What it helps with',
          worthCents: 1900,
        });
      });
    });

    it('says how many workbooks each library ebook is on', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const first = await makeProduct(tx, 'c1');
        const second = await makeProduct(tx, 'c2');
        const ebookId = await makeEbook(tx, 'counted');

        await repo.attachEbook(first, ebookId);
        await repo.attachEbook(second, ebookId);

        expect((await myLibrary(repo)).at(0)?.usedOnProducts).toBe(2);
      });
    });

    it('keeps the ebook in the library when a workbook drops it', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'drops');
        const ebookId = await makeEbook(tx, 'survives');

        const bonusId = await repo.attachEbook(productId, ebookId);
        await repo.detach(productId, bonusId);

        /* "Reuse one you've added before" depends on exactly this. */
        expect((await myLibrary(repo)).map((e) => e.id)).toEqual([ebookId]);
      });
    });
  });

  describe('deleting the workbook', () => {
    it('takes its bonus attachments with it', async () => {
      await inSnapshot(async (tx) => {
        const repo = createBonusesRepository(tx);
        const productId = await makeProduct(tx, 'doomed');
        const ebookId = await makeEbook(tx, 'orphan');

        await repo.attachEbook(productId, ebookId);
        await tx.delete(products).where(eq(products.id, productId));

        const left = await tx
          .select({ id: productBonuses.id })
          .from(productBonuses)
          .where(eq(productBonuses.productId, productId));

        expect(left).toHaveLength(0);
        /* But the ebook itself is untouched. */
        expect((await myLibrary(repo)).map((e) => e.id)).toEqual([ebookId]);
      });
    });
  });
});
