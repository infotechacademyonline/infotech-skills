/**
 * story-persistence.integration.test.ts
 * Storing and reading back a product story, against real PostgreSQL.
 *
 * Two rules are worth a real database rather than a mock. First, blocks
 * go into a jsonb column and come back out as whatever Postgres decided
 * to store - the round trip is the thing being tested, and a stub would
 * only prove the stub. Second, a story and the old Markdown live in the
 * same row, and the one failure that would really hurt is a save of one
 * quietly wiping the other: nineteen published workbooks still render
 * from `description_md`.
 *
 * Each case runs inside a transaction that is rolled back.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { products } from '@/db/schema';
import { defaultStory, type StoryBlock } from '@/features/catalog/story';
import { createAdminProductsRepository } from './products';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-story-';

class Rollback extends Error {}

describeIfDb('a product story - against real Postgres', () => {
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
      await db.transaction(
        async (tx) => {
          await fn(tx as unknown as Db);
          throw new Rollback();
        },
        { isolationLevel: 'repeatable read' },
      );
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
  }

  async function makeProduct(
    tx: Db,
    tag: string,
    descriptionMd: string | null = null,
  ): Promise<{ id: string; slug: string }> {
    const [row] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}${tag}`,
        title: `${PREFIX}${tag}`,
        level: 'all_levels',
        status: 'published',
        descriptionMd,
      })
      .returning({ id: products.id, slug: products.slug });
    return row as { id: string; slug: string };
  }

  const read = async (tx: Db, id: string) => {
    const [row] = await tx
      .select({
        storyBlocks: products.storyBlocks,
        descriptionMd: products.descriptionMd,
      })
      .from(products)
      .where(eq(products.id, id));
    return row;
  };

  const filledStory = (): StoryBlock[] => [
    {
      id: 'one',
      kind: 'big_promise',
      on: true,
      label: 'FOR SQL PEOPLE',
      headline: 'Find out why your queries are slow',
      sub: 'Then fix them.',
    },
    {
      id: 'two',
      kind: 'outcomes',
      on: true,
      items: ['Read a query plan', 'Pick the right index'],
    },
  ];

  it('stores a story and reads it back unchanged', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'round-trip');
      const story = filledStory();

      await createAdminProductsRepository(tx).updateStory(id, {
        storyBlocks: story,
      });

      const row = await read(tx, id);
      expect(row?.storyBlocks).toEqual(story);
    });
  });

  it('keeps the blocks in the order they were given', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'order');
      const reversed = [...defaultStory()].reverse();

      await createAdminProductsRepository(tx).updateStory(id, {
        storyBlocks: reversed,
      });

      const stored = (await read(tx, id))?.storyBlocks ?? [];
      /* jsonb does not reorder a JSON array - only the keys inside an
         object - so the running order of the page is safe here. This
         asserts it rather than trusting the documentation. */
      expect(stored.map((block) => block.kind)).toEqual(
        reversed.map((block) => block.kind),
      );
    });
  });

  /*
   * The guard. The story form and the old Markdown form each send one
   * field, and a save of either must not blank the other.
   */
  it('leaves the Markdown alone when only blocks are saved', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'keep-md', '# The old story');

      await createAdminProductsRepository(tx).updateStory(id, {
        storyBlocks: filledStory(),
      });

      const row = await read(tx, id);
      expect(row?.descriptionMd).toBe('# The old story');
      expect(row?.storyBlocks).toHaveLength(2);
    });
  });

  it('leaves the blocks alone when only the Markdown is saved', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'keep-blocks');
      const repository = createAdminProductsRepository(tx);

      await repository.updateStory(id, { storyBlocks: filledStory() });
      await repository.updateStory(id, { descriptionMd: '# Rewritten' });

      const row = await read(tx, id);
      expect(row?.descriptionMd).toBe('# Rewritten');
      expect(row?.storyBlocks).toHaveLength(2);
    });
  });

  it('clears a story when null is passed on purpose', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'clear');
      const repository = createAdminProductsRepository(tx);

      await repository.updateStory(id, { storyBlocks: filledStory() });
      await repository.updateStory(id, { storyBlocks: null });

      const row = await read(tx, id);
      /* Explicit null is how a workbook goes back to its Markdown, so it
         has to reach the column - unlike undefined, just above. */
      expect(row?.storyBlocks).toBeNull();
    });
  });

  it('does nothing, and does not error, when given neither field', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'noop', '# Untouched');
      const repository = createAdminProductsRepository(tx);
      await repository.updateStory(id, { storyBlocks: filledStory() });

      /* An empty .set() is a SQL syntax error, so this would throw if the
         repository did not check before issuing the update. */
      await expect(repository.updateStory(id, {})).resolves.toBeUndefined();

      const row = await read(tx, id);
      expect(row?.descriptionMd).toBe('# Untouched');
      expect(row?.storyBlocks).toHaveLength(2);
    });
  });

  it('survives the characters that break naive JSON handling', async () => {
    await inSnapshot(async (tx) => {
      const { id } = await makeProduct(tx, 'awkward');
      const story: StoryBlock[] = [
        {
          id: 'q',
          kind: 'quote',
          on: true,
          body: 'He said "it\'s fine" — then \\ the pipeline broke\nagain',
          attribution: 'Someone, 100% sure',
        },
      ];

      await createAdminProductsRepository(tx).updateStory(id, {
        storyBlocks: story,
      });

      const row = await read(tx, id);
      expect(row?.storyBlocks).toEqual(story);
    });
  });

  describe('offering a story to copy', () => {
    it('lists a workbook that has one, and not the one asking', async () => {
      await inSnapshot(async (tx) => {
        const mine = await makeProduct(tx, 'asking');
        const other = await makeProduct(tx, 'has-one');
        const repository = createAdminProductsRepository(tx);

        await repository.updateStory(mine.id, { storyBlocks: filledStory() });
        await repository.updateStory(other.id, { storyBlocks: filledStory() });

        const sources = await repository.storySources(mine.id);
        const slugs = sources.map((source) => source.slug);

        expect(slugs).toContain(other.slug);
        expect(slugs).not.toContain(mine.slug);
      });
    });

    it('leaves out workbooks with no story', async () => {
      await inSnapshot(async (tx) => {
        const mine = await makeProduct(tx, 'asking-2');
        const bare = await makeProduct(tx, 'no-story');

        const sources = await createAdminProductsRepository(tx).storySources(
          mine.id,
        );
        expect(sources.map((source) => source.slug)).not.toContain(bare.slug);
      });
    });
  });
});
