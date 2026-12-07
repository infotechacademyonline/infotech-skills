/**
 * auth.test.ts
 * Tests for the one decision in auth.ts that is ours rather than Better
 * Auth's: it must refuse to run without a signing secret.
 * Run by: `pnpm test` (node project).
 *
 * The rest of that file is configuration — cookie attributes, session
 * lifetimes, plugin options — and a unit test of configuration only
 * restates it. "expect(config.sameSite).toBe('lax')" next to
 * "sameSite: 'lax'" proves that two lines agree with each other, not that
 * the browser receives the cookie. The E2E suite signs in through a real
 * browser and a real email, which is where those settings are genuinely
 * exercised.
 *
 * The secret check is different. It is a guard with a branch, and the thing
 * it prevents — Better Auth falling back to a built-in default key, so that
 * anyone who has read the library's source can forge a session cookie for
 * any account — is the single worst failure available in this file.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * A longer timeout than the 5s default, for one specific reason: this file
 * pays to load better-auth from cold, and the library is large. Measured
 * on this machine that import takes about five seconds, so the first test
 * failed with a timeout while four identical ones passed — a result that
 * looks like flakiness and is really a cold start.
 *
 * Raised here rather than globally, so a genuinely slow test anywhere else
 * still gets caught. The cold start is paid ONCE now; see the note on
 * `freshAuth` below for why that took a second attempt to get right.
 */
vi.setConfig({ testTimeout: 30_000 });

let envValues: Record<string, unknown>;

vi.mock('@/lib/env', () => ({
  get env() {
    return envValues;
  },
}));

/*
 * The database is never reached: the secret check happens before
 * drizzleAdapter(getDb()) is evaluated, which is itself worth pinning —
 * see the last test.
 */
const getDb = vi.fn(() => ({}));
vi.mock('@/db', () => ({ getDb }));

const BASE_ENV = {
  BETTER_AUTH_SECRET: 'a-secret-long-enough-to-be-plausible-0001',
  BETTER_AUTH_URL: 'http://localhost:3000',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  NODE_ENV: 'test',
};

/*
 * Imported ONCE, at module scope, and deliberately so.
 *
 * The first version of this helper called `vi.resetModules()` before every
 * test and re-imported './auth' each time. That looked like good hygiene
 * and was the cause of a real flake: resetting the module graph
 * invalidates better-auth too, so all five tests paid the five-second cold
 * import instead of one. Run on its own the file passed; run by
 * `pnpm test` alongside the jsdom project, competing for the same cores,
 * three of them blew through even a 30-second timeout. The failure moved
 * between runs, which is what made it read as flakiness.
 *
 * Re-importing was never necessary. Nothing in auth.ts reads the
 * environment at module scope — `createAuth()` reads it when it is called
 * — and the only state that survives between tests is the instance cached
 * on `globalThis.iskAuth`, which `freshAuth` clears explicitly. So
 * swapping `envValues` and clearing the cache gives each test the same
 * clean slate for a fraction of the cost.
 *
 * The lesson worth keeping: `vi.resetModules()` is not free, and its cost
 * is paid on your dependencies rather than on your own code.
 */
const authModule = await import('./auth');

function freshAuth(env: Record<string, unknown>) {
  envValues = env;
  (globalThis as { iskAuth?: unknown }).iskAuth = undefined;
  getDb.mockClear();
  return authModule;
}

afterEach(() => {
  (globalThis as { iskAuth?: unknown }).iskAuth = undefined;
});

describe('getAuth', () => {
  it('refuses to build an instance with no signing secret', async () => {
    const { getAuth } = freshAuth({
      ...BASE_ENV,
      BETTER_AUTH_SECRET: undefined,
    });

    expect(() => getAuth()).toThrow(/BETTER_AUTH_SECRET is not set/);
  });

  it('says how to fix it', async () => {
    /*
     * The error is the entire user interface of this failure. Someone
     * meets it on their first clone of the repository, so it has to carry
     * the command that resolves it rather than only the name of a missing
     * variable.
     */
    const { getAuth } = freshAuth({
      ...BASE_ENV,
      BETTER_AUTH_SECRET: undefined,
    });

    expect(() => getAuth()).toThrow(/openssl rand -base64 32/);
    expect(() => getAuth()).toThrow(/\.env\.local/);
  });

  it('does not touch the database before refusing', async () => {
    /*
     * Order matters: a misconfigured instance should fail on the
     * configuration, not after opening a connection pool it is about to
     * abandon. It also means this test needs no database.
     */
    const { getAuth } = freshAuth({
      ...BASE_ENV,
      BETTER_AUTH_SECRET: undefined,
    });

    expect(() => getAuth()).toThrow();
    expect(getDb).not.toHaveBeenCalled();
  });

  it('builds an instance when the secret is present', async () => {
    const { getAuth } = freshAuth(BASE_ENV);

    const auth = getAuth();
    expect(auth).toBeTruthy();
    expect(auth.api).toBeTruthy();
    expect(getDb).toHaveBeenCalledTimes(1);
  });

  it('builds it once and reuses it', async () => {
    /*
     * Each instance carries its own connection pool. Without the cache,
     * hot reload in development would build a fresh one on every save
     * until Postgres starts refusing connections — a failure that looks
     * like a database fault and is a module-reload leak.
     */
    const { getAuth } = freshAuth(BASE_ENV);

    const first = getAuth();
    const second = getAuth();

    expect(second).toBe(first);
    expect(getDb).toHaveBeenCalledTimes(1);
  });
});
