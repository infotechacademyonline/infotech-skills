/**
 * uploads.integration.test.ts
 * The job row's rules, against real PostgreSQL.
 *
 * Why not mocked: every claim here is the database's. "A done job must
 * name a version" is a CHECK constraint; "a stale job is swept" is a
 * WHERE on a timestamp. A mock would agree with whatever it was told.
 *
 * Each case runs inside a REPEATABLE READ transaction that is rolled
 * back, for the same reason as stats.integration.test.ts: other test
 * files write to these tables in parallel, and failStale is deliberately
 * shop-wide. The snapshot keeps their rows out of our assertions and the
 * rollback is the cleanup.
 */
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { products, productVersions, users, versionUploads } from '@/db/schema';
import { createUploadsRepository, STALE_AFTER_MS } from './uploads';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;
const PREFIX = 'zz-upl-';

class Rollback extends Error {}

describeIfDb('version upload jobs - against real Postgres', () => {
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

  async function fixtures(tx: Db) {
    const [product] = await tx
      .insert(products)
      .values({
        slug: `${PREFIX}book`,
        title: `${PREFIX}book`,
        level: 'beginner',
        status: 'draft',
      })
      .returning({ id: products.id });

    const [actor] = await tx
      .insert(users)
      .values({
        email: `${PREFIX}editor@example.test`,
        name: 'Editor',
        emailVerified: true,
        role: 'editor',
      })
      .returning({ id: users.id });

    if (!product || !actor) throw new Error('fixtures failed');
    return { productId: product.id, actorId: actor.id };
  }

  function newJob(productId: string, actorId: string) {
    return {
      productId,
      actorId,
      filename: 'book.pdf',
      fileSizeBytes: 2048,
      versionLabel: '1.0',
      changelog: null,
      makeCurrent: true,
    };
  }

  it('records a queued job and reports it as active', async () => {
    await inSnapshot(async (tx) => {
      const { productId, actorId } = await fixtures(tx);
      const uploads = createUploadsRepository(tx);

      expect(await uploads.hasActive(productId)).toBe(false);

      const id = await uploads.start(newJob(productId, actorId));

      expect(id).toBeTruthy();
      expect(await uploads.hasActive(productId)).toBe(true);
    });
  });

  it('stops being active once it is done', async () => {
    await inSnapshot(async (tx) => {
      const { productId, actorId } = await fixtures(tx);
      const uploads = createUploadsRepository(tx);

      const id = await uploads.start(newJob(productId, actorId));
      await uploads.markRunning(id);
      expect(await uploads.hasActive(productId)).toBe(true);

      /*
       * markDone needs a real version id - the foreign key says so, and
       * that is the point. A job cannot claim success by naming nothing.
       */
      const [version] = await tx
        .insert(productVersions)
        .values({
          productId,
          versionLabel: '1.0',
          storageKey: `${PREFIX}book.pdf`,
          isCurrent: true,
        })
        .returning({ id: productVersions.id });

      if (!version) throw new Error('could not create a version');
      await uploads.markDone(id, version.id);

      expect(await uploads.hasActive(productId)).toBe(false);
    });
  });

  it('refuses to call a job done without a version', async () => {
    await inSnapshot(async (tx) => {
      const { productId, actorId } = await fixtures(tx);
      const uploads = createUploadsRepository(tx);
      const id = await uploads.start(newJob(productId, actorId));

      /*
       * The database refuses this, not the repository. Worth stating as
       * a test: it is the guarantee that a crash between "published" and
       * "recorded" can never read as success.
       */
      /*
       * Drizzle wraps the driver error, so the constraint name is in the
       * cause rather than the message. Walking the chain is the
       * difference between proving WHICH rule refused this and merely
       * proving that something, somewhere, threw.
       */
      let refusal = '';
      try {
        await tx
          .update(versionUploads)
          .set({ status: 'done' })
          .where(eq(versionUploads.id, id));
      } catch (error) {
        let current: unknown = error;
        while (current instanceof Error) {
          refusal += ` ${current.message}`;
          current = (current as { cause?: unknown }).cause;
        }
      }

      expect(refusal).toContain('version_uploads_done_has_version');
    });
  });

  it('records a failure with its reason, and never a blank one', async () => {
    await inSnapshot(async (tx) => {
      const { productId, actorId } = await fixtures(tx);
      const uploads = createUploadsRepository(tx);
      const id = await uploads.start(newJob(productId, actorId));

      /* An empty message would violate the constraint; it substitutes. */
      await uploads.markFailed(id, '   ');

      const [row] = await tx
        .select({ status: versionUploads.status, error: versionUploads.error })
        .from(versionUploads)
        .where(eq(versionUploads.id, id));

      expect(row?.status).toBe('failed');
      expect(row?.error).toBeTruthy();
      expect(await uploads.hasActive(productId)).toBe(false);
    });
  });

  it('sweeps a job whose process died, and leaves a fresh one alone', async () => {
    await inSnapshot(async (tx) => {
      const { productId, actorId } = await fixtures(tx);
      const uploads = createUploadsRepository(tx);

      const stale = await uploads.start(newJob(productId, actorId));
      const fresh = await uploads.start(newJob(productId, actorId));

      const longAgo = new Date(Date.now() - STALE_AFTER_MS - 60_000);
      await tx
        .update(versionUploads)
        .set({ status: 'running', startedAt: longAgo })
        .where(eq(versionUploads.id, stale));
      await tx
        .update(versionUploads)
        .set({ status: 'running', startedAt: new Date() })
        .where(eq(versionUploads.id, fresh));

      await uploads.failStale();

      const rows = await tx
        .select({ id: versionUploads.id, status: versionUploads.status })
        .from(versionUploads)
        .where(eq(versionUploads.productId, productId));

      const byId = new Map(rows.map((r) => [r.id, r.status]));

      /*
       * The one that has been "running" for half an hour is gone; the
       * one that started a second ago is still going. A sweep that
       * cannot tell those apart kills live renders.
       */
      expect(byId.get(stale)).toBe('failed');
      expect(byId.get(fresh)).toBe('running');
    });
  });

  it('reports progress as it renders', async () => {
    await inSnapshot(async (tx) => {
      const { productId, actorId } = await fixtures(tx);
      const uploads = createUploadsRepository(tx);
      const id = await uploads.start(newJob(productId, actorId));

      await uploads.markRunning(id);
      await uploads.reportProgress(id, 34);

      const [job] = await uploads.listForProduct(productId);

      expect(job?.pagesRendered).toBe(34);
      expect(job?.status).toBe('running');
    });
  });
});
