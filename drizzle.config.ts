/**
 * drizzle.config.ts
 * Tells Drizzle Kit where the schema is, where migrations go, and which
 * database to compare against.
 * Called by: `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:studio`.
 *
 * This runs as a command-line tool, not inside the application, so it reads
 * process.env directly instead of importing src/lib/env.ts. That module
 * validates the whole environment on import — including variables a
 * migration has no use for — and would refuse to run here for the wrong
 * reasons.
 */
import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

/*
 * Next.js loads these files for us when the app runs. Drizzle Kit is a
 * separate command-line tool and does not, so it sees an empty environment
 * and reports a missing DATABASE_URL that is in fact sitting in a file.
 *
 * The ORDER matters more than it looks. Next.js reads
 * .env.development.local before .env.local in development, so a developer
 * whose .env.local points at the deployed database still gets their local
 * one. This file used to read .env.local alone - which meant `pnpm
 * db:migrate` on a laptop could, and did, run migrations straight against
 * production while every other command stayed local.
 *
 * process.loadEnvFile does not overwrite a variable that is already set,
 * so loading the development file FIRST is what gives it precedence - and
 * an explicit DATABASE_URL=... in front of the command still beats both.
 *
 * process.loadEnvFile is built into Node (20.6+), so this needs no dotenv
 * dependency. The existsSync guards matter in CI, where there are no env
 * files and the variables come from the workflow instead; loadEnvFile
 * throws on a missing file rather than shrugging.
 */
const envFiles =
  process.env.NODE_ENV === 'production'
    ? ['.env.local']
    : ['.env.development.local', '.env.local'];

/*
 * Whether the address came from the real environment or from a file on
 * disk. The deploy sets DATABASE_URL in the workflow step, so it is
 * already here; a laptop gets it from one of the files below. The guard
 * at the bottom needs to tell those two apart.
 */
const fromEnvironment = Boolean(process.env.DATABASE_URL);

for (const file of envFiles) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env.local, then run ' +
      '`pnpm services:up` to start Postgres.',
  );
}

/*
 * Refuse to migrate a remote database that nobody asked for.
 *
 * `pnpm db:migrate` applies DDL. Pointed at a deployment by accident it
 * is not a slow test run, it is a schema change on a live store - and
 * this exact accident has happened here, when .env.local held the
 * deployed address and this file read .env.local alone.
 *
 * The deploy is unaffected: it puts DATABASE_URL in the workflow step,
 * so it arrives in the environment rather than from a file, which is
 * precisely the difference checked below. The same list of local names
 * as tests/setup/env.ts, and the same reason for exact names rather
 * than a substring: "contains localhost" would accept
 * localhost.example.com, which is somebody else's server.
 */
const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  'host.docker.internal',
  'db',
  'isk-db',
]);

const OVERRIDE = 'ALLOW_REMOTE_MIGRATION';

if (!fromEnvironment && process.env[OVERRIDE] !== '1') {
  let host: string | null = null;

  try {
    host = new URL(url).hostname;
  } catch {
    host = null;
  }

  if (host === null || !LOCAL_HOSTS.has(host)) {
    throw new Error(
      [
        '',
        `Refusing to run against a NON-LOCAL database: ${host ?? '(unparseable URL)'}`,
        '',
        'This address came from an env file, not from the environment,',
        'so it is almost certainly a local command pointed at a',
        'deployment by accident. Migrations change the schema.',
        '',
        'The deploy workflow passes DATABASE_URL in the step itself and',
        `is unaffected. To do this on purpose, set ${OVERRIDE}=1.`,
        '',
      ].join('\n'),
    );
  }
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',

  /*
   * Migrations are SQL files checked into git (blueprint section 10). They
   * are reviewed like code, run in CI before deploy, and never edited once
   * applied — a migration that has run somewhere is history, and rewriting
   * history leaves two databases that disagree about what they are.
   */
  out: './drizzle',

  dbCredentials: { url },

  /* Print the SQL and ask before touching anything destructive. */
  verbose: true,
  strict: true,
});
