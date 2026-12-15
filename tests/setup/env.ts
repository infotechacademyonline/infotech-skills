/**
 * tests/setup/env.ts
 * Points the test suite at this machine, and refuses to let it talk to
 * anything else.
 * Read by: vitest.config.mts, as a setupFile for the `node` project. It
 * runs before every test FILE in that project, including the ones that
 * never touch a database.
 *
 * The problem this solves
 * ----------------------
 * Every integration test in this codebase begins by calling
 * `process.loadEnvFile('.env.local')`, and .env.local on a working
 * machine points at the PRODUCTION database. So `pnpm test` - and with
 * it the pre-push hook - ran the integration suites against production:
 * creating zz- fixtures, deleting rows by slug, and timing out because
 * every query was a round-trip to eu-west-2.
 *
 * Nothing was lost. It was luck, not design: the suite does not fail
 * safe, it fails slow, and a test that TRUNCATEs would have been the
 * same accident with a different ending.
 *
 * How the fix works
 * -----------------
 * `process.loadEnvFile` does not overwrite a variable that is already
 * set - it only fills gaps. Verified rather than assumed:
 *
 *   PROBE_VAR already set  ->  stays "from_shell" after loading a file
 *   PROBE_VAR unset        ->  becomes "from_file"
 *
 * So whichever file is read FIRST wins, and this runs first. Loading
 * .env.test here makes the later .env.local call a no-op for everything
 * .env.test defines. The thirteen test files did not have to change.
 *
 * That ordering is also the whole fragility of it: anything that loads
 * .env.local earlier would win instead. Hence the guard below, which
 * does not depend on load order at all - it checks the value that
 * actually ended up in the environment, whatever put it there.
 */
import { existsSync } from 'node:fs';

/*
 * Local defaults first. Absent in CI, where the workflow provides the
 * addresses of its own service containers - so this is `if exists`
 * rather than a hard requirement.
 */
if (existsSync('.env.test')) {
  process.loadEnvFile('.env.test');
}

/**
 * Hostnames that mean "this machine".
 *
 * Deliberately a list of exact names and not a pattern. "contains
 * localhost" would accept `localhost.production.example.com`, which
 * resolves to somebody else's server - the kind of check that reads as
 * safe in review and is not.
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

/** The deliberate escape hatch, for the rare case of testing a remote. */
const OVERRIDE = 'ALLOW_REMOTE_TEST_SERVICES';

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function refuse(what: string, host: string): never {
  throw new Error(
    [
      '',
      `The test suite was pointed at a NON-LOCAL ${what}: ${host}`,
      '',
      'Integration tests create and delete rows. Against a real',
      'deployment that is data loss, so the suite stops here rather',
      'than finding out.',
      '',
      'Most likely .env.test is missing and .env.local filled the gap.',
      'Check that .env.test exists, then run `docker compose up -d`.',
      '',
      `If you genuinely mean to test a remote service, set ${OVERRIDE}=1.`,
      '',
    ].join('\n'),
  );
}

if (process.env[OVERRIDE] !== '1') {
  /*
   * Checked only when set. A unit test needs neither variable, and
   * demanding them would turn this guard into something people delete.
   */
  const databaseUrl = process.env.DATABASE_URL;

  if (databaseUrl) {
    const host = hostOf(databaseUrl);
    /*
     * An unparseable URL is refused too. "We could not tell where this
     * points" is not a reason to carry on and find out.
     */
    if (host === null) refuse('database URL', '(unparseable)');
    if (!LOCAL_HOSTS.has(host)) refuse('database', host);
  }

  /*
   * S3 as well. An empty or absent endpoint is not harmless here - it is
   * how the AWS SDK is told to use the real AWS, so a storage test with
   * no endpoint uploads to the live bucket.
   */
  const endpoint = process.env.S3_ENDPOINT;

  if (endpoint && endpoint.trim() !== '') {
    const host = hostOf(endpoint);
    if (host === null) refuse('S3 endpoint', '(unparseable)');
    if (!LOCAL_HOSTS.has(host)) refuse('S3 endpoint', host);
  }
}
