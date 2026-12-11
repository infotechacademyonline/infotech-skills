/**
 * publish-workbook.ts
 * Put a file in the private bucket and record it as a release.
 * Called by: a person, at a terminal. `pnpm workbook:publish`.
 *
 * This is the admin panel's job, done by hand until the admin panel exists.
 * It is deliberately a CLI and not a route: an upload endpoint is the
 * highest-risk surface in this application - arbitrary bytes, from a
 * privileged account, into a bucket whose contents are later sold - and it
 * deserves its own step with its own thinking about size limits, streaming
 * and audit entries. A script that only runs when somebody types it has no
 * attack surface at all.
 *
 * Everything it does goes through the same service the admin panel will
 * call, so none of this logic has to be written twice.
 *
 *   pnpm workbook:publish --list
 *   pnpm workbook:publish --slug trace-incident-investigation \
 *     --file ./TRACE.pdf --label 1.0 --current
 *   pnpm workbook:publish --slug some-workbook --placeholder --label 0.1
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { createDbClient } from '@/db/client';
import { products, users } from '@/db/schema';
import { audit } from '@/features/audit/server';
import { roleAtLeast } from '@/features/auth/roles';
import { buildPages } from '@/features/reader/pages.builder';
import { renderPages } from '@/features/reader/render';
import { createPagesRepository } from '@/features/reader/server/pages.repository';
import { storage } from '@/features/storage/server';
import { versionsRepository, versionsWith } from '@/features/versions/server';
import { VersionError } from '@/features/versions/server/versions.service';
import { makePlaceholderPdf } from './lib/placeholder-pdf';

/*
 * .env.local is loaded by NODE, before this file runs, via
 * `--env-file-if-exists` in the pnpm script. It cannot be done here.
 *
 * The obvious version - `process.loadEnvFile('.env.local')` at the top of
 * this file - does not work, and the reason is worth knowing: IMPORTS ARE
 * EVALUATED BEFORE TOP-LEVEL STATEMENTS. `@/features/versions/server` pulls
 * in `src/lib/env.ts`, which validates the whole environment the moment it
 * is imported, so by the time a `loadEnvFile` call on line 30 would run,
 * the process has already died complaining that DATABASE_URL is undefined.
 *
 * The same script also needs `--conditions=react-server`, because the
 * feature modules begin with `import 'server-only'` - a package whose
 * default entry THROWS, and whose react-server export is an empty module.
 * That guard is what stops a client component importing the bucket, so the
 * right move is to satisfy the condition rather than remove the guard.
 */

/** The one variable this script cannot work without. */
function requiredDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;

  if (!url || url.trim() === '') {
    console.error('DATABASE_URL is not set. Is .env.local in place?');
    process.exit(1);
  }

  return url;
}

/** Minimal flag parsing. No dependency for nine options. */
function readFlags(argv: string[]): Map<string, string | true> {
  const flags = new Map<string, string | true>();

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined || !token.startsWith('--')) continue;

    const name = token.slice(2);
    const next = argv[index + 1];

    if (next === undefined || next.startsWith('--')) {
      flags.set(name, true);
    } else {
      flags.set(name, next);
      index += 1;
    }
  }

  return flags;
}

function text(value: string | true | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

const USAGE = `
Publish a workbook file as a version.

  --as <email>         who is publishing         (required)
  --slug <slug>        which workbook            (required)
  --label <label>      version label, e.g. 1.0  (required)
  --file <path>        the file to publish
  --placeholder        generate a one-page PDF instead of reading a file
  --current            promote it to the version downloads serve
  --pages <n>          page count, if you know it
  --changelog <text>   what changed in this release
  --list               list workbooks and what is published, then exit
`;

async function listWorkbooks(db: Db): Promise<void> {
  const repository = versionsRepository(db);

  const rows = await db
    .select({ id: products.id, slug: products.slug, title: products.title })
    .from(products)
    .orderBy(products.slug);

  console.info(`\n${rows.length} workbooks\n`);

  for (const row of rows) {
    const current = await repository.findCurrent(row.id);
    const state = current
      ? `v${current.versionLabel}  ${current.fileSizeBytes ?? 0} bytes`
      : 'nothing published';

    console.info(`  ${row.slug.padEnd(38)} ${state}`);
  }

  console.info('');
}

async function main(db: Db): Promise<void> {
  const flags = readFlags(process.argv.slice(2));

  if (flags.has('help')) {
    console.info(USAGE);
    return;
  }

  if (flags.has('list')) {
    await listWorkbooks(db);
    return;
  }

  const slug = text(flags.get('slug'));
  const label = text(flags.get('label'));

  if (!slug || !label) {
    console.error('Both --slug and --label are required.');
    console.info(USAGE);
    process.exitCode = 1;
    return;
  }

  /*
   * Who is doing this.
   *
   * Until now a file reached the bucket because somebody typed a command,
   * and the only record of who was the version row itself - no actor, no
   * reason. A CLI has no session to read, so it has to be told, and
   * `--as` is required rather than optional: an audit trail with holes in
   * it where people were in a hurry is not an audit trail.
   *
   * This is also where `editor` finally means something. The role has
   * existed since phase 2 and nothing enforced it, because there was no
   * caller to check.
   */
  const actorEmail = text(flags.get('as'))?.trim().toLowerCase();

  if (!actorEmail) {
    console.error(
      'Who is publishing? Pass --as <email>. It is recorded in the audit log.',
    );
    console.info(USAGE);
    process.exitCode = 1;
    return;
  }

  const [actor] = await db
    .select({ id: users.id, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.email, actorEmail))
    .limit(1);

  if (!actor) {
    console.error(`No account with the email ${actorEmail}.`);
    process.exitCode = 1;
    return;
  }

  if (!roleAtLeast(actor.role, 'editor')) {
    console.error(
      `${actor.email} has the ${actor.role} role. Publishing belongs to ` +
        'editor and above.',
    );
    process.exitCode = 1;
    return;
  }

  const filePath = text(flags.get('file'));
  const usePlaceholder = flags.has('placeholder');

  if (!filePath && !usePlaceholder) {
    console.error('Give either --file <path> or --placeholder.');
    process.exitCode = 1;
    return;
  }

  let body: Uint8Array;
  let filename: string;

  if (filePath) {
    if (!existsSync(filePath)) {
      console.error(`No file at ${filePath}`);
      process.exitCode = 1;
      return;
    }
    body = new Uint8Array(readFileSync(filePath));
    filename = basename(filePath);
  } else {
    /*
     * A real, valid, one-page PDF rather than a text file renamed. The
     * point of a placeholder is to exercise the whole path - magic-number
     * check, checksum, bucket, signed URL, a browser actually opening it -
     * and a fake PDF would stop at the first of those.
     */
    body = makePlaceholderPdf({ title: slug, version: label });
    filename = `${slug}.pdf`;
    console.info(`Generated a placeholder PDF, ${body.length} bytes.`);
  }

  const pages = text(flags.get('pages'));

  try {
    /*
     * The renderer is wired HERE, in the script, and nowhere the
     * application can reach. It drags @napi-rs/canvas and its native
     * Skia binary behind it, which Turbopack cannot bundle - and which
     * has no business in a serverless function anyway, since rendering a
     * 200-page workbook takes about eight minutes and Vercel allows five.
     */
    const bucket = storage();
    const pageRows = createPagesRepository(db);

    const pagesPort = {
      build: (input: {
        productId: string;
        versionId: string;
        body: Uint8Array;
      }) => buildPages({ storage: bucket, render: renderPages }, input),
      save: async (input: {
        versionId: string;
        pages: {
          pageNumber: number;
          widthPt: number;
          heightPt: number;
          text: string;
        }[];
      }) => {
        await pageRows.createAll(
          input.pages.map((page) => ({ versionId: input.versionId, ...page })),
        );
      },
    };

    const published = await versionsWith(db, pagesPort).publish({
      productSlug: slug,
      versionLabel: label,
      body,
      filename,
      pageCount: pages ? Number.parseInt(pages, 10) : null,
      changelog: text(flags.get('changelog')) ?? null,
      makeCurrent: flags.has('current'),
    });

    /*
     * Recorded AFTER the publish, never before: an audit entry for
     * something that then failed is a lie in the one table nobody can
     * correct. The publish is the fact; this is the record of it.
     *
     * A failure to write the entry is deliberately NOT swallowed. If the
     * log is broken we want to know at once, while the person who just
     * published is still standing there - not three months later when
     * somebody asks who published this.
     */
    await audit(db).record({
      actor: { id: actor.id, email: actor.email, role: actor.role },
      action: 'version.published',
      subject: { type: 'version', id: published.id },
      summary:
        `Published ${published.versionLabel} of ${slug}` +
        (published.isCurrent
          ? ', and made it the current version'
          : ' as a draft'),
      details: {
        productSlug: slug,
        versionLabel: published.versionLabel,
        isCurrent: published.isCurrent,
        fileSizeBytes: published.fileSizeBytes,
        checksumSha256: published.checksumSha256,
        pageCount: published.pageCount ?? null,
      },
    });

    console.info('\nPublished.\n');
    console.info(`  version      ${published.versionLabel}`);
    console.info(`  key          ${published.storageKey}`);
    console.info(`  size         ${published.fileSizeBytes} bytes`);
    console.info(`  sha-256      ${published.checksumSha256}`);
    console.info(
      `  current      ${published.isCurrent ? 'yes' : 'no (draft)'}`,
    );
    console.info(`  saves as     ${published.downloadFilename}`);
    console.info(`  published by ${actor.email}\n`);

    if (!published.isCurrent) {
      console.info(
        'Pass --current to make this the version downloads serve.\n',
      );
    }
  } catch (error) {
    if (error instanceof VersionError) {
      /* An expected refusal: say what is wrong, not where it threw. */
      console.error(`\n${error.code}: ${error.message}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

/*
 * Its own pool, not the app's. `getDb()` caches a pool on globalThis on
 * purpose - a hot reload must not leak connections - but in a script that
 * means the work finishes and the process never exits.
 *
 * And `main().catch(...)` rather than a top-level await: tsx transpiles to
 * CommonJS here, where top-level await is a syntax error. The seed script
 * ends the same way for the same reason.
 */
const connection = createDbClient(requiredDatabaseUrl(), { max: 2 });

main(connection.db)
  .catch((error: unknown) => {
    console.error('\nPublishing failed:', error);
    process.exitCode = 1;
  })
  .finally(() => connection.sql.end());
