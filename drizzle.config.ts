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
 * Next.js loads .env.local for us when the app runs. Drizzle Kit is a
 * separate command-line tool and does not, so it sees an empty environment
 * and reports a missing DATABASE_URL that is in fact sitting in the file.
 *
 * process.loadEnvFile is built into Node (20.6+), so this needs no dotenv
 * dependency. The existsSync guard matters in CI, where there is no
 * .env.local and the variables come from the workflow instead; loadEnvFile
 * throws on a missing file rather than shrugging.
 */
if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env.local, then run ' +
      '`pnpm services:up` to start Postgres.',
  );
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
