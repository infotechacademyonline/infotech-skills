/**
 * boot-env.test.ts
 * Tests the startup guard: does a broken environment actually kill the
 * process, and only in production?
 *
 * This matters more than most tests in the repository. The guard exists
 * because a container with an invalid environment used to log "Ready" and
 * then serve 500s to everyone - it joined the load balancer and the deploy
 * went green. The behaviour was verified by hand against a real container
 * (bad env, exit code 1), but a hand check protects one afternoon. This
 * protects every afternoon after it.
 *
 * The thing being tested is a side effect - process.exit - so it has to be
 * replaced with a spy. Note what that costs: a spied process.exit does NOT
 * stop execution, while the real one does, so the code after it runs here
 * and would not in production. That is fine for this function, which does
 * nothing afterwards, and would be a trap in one that did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateEnvOrExit } from './boot-env';

/** A complete, valid local environment. */
const VALID = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://isk:isk_local_dev@127.0.0.1:5432/isk_dev',
  REDIS_URL: 'redis://127.0.0.1:6379',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  EMAIL_FROM: 'Infotech Skills <no-reply@infotechskills.test>',
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  SKIP_ENV_VALIDATION: '',
} as const;

function stub(overrides: Record<string, string> = {}) {
  vi.resetModules();
  for (const [key, value] of Object.entries({ ...VALID, ...overrides })) {
    vi.stubEnv(key, value);
  }
}

beforeEach(() => {
  // The function logs the error it caught. Silencing it keeps the test
  // output readable - a passing suite should be quiet, so that noise in it
  // means something.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('validateEnvOrExit', () => {
  it('returns quietly when the environment is valid', async () => {
    stub();
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);

    await expect(validateEnvOrExit()).resolves.toBeUndefined();
    expect(exit).not.toHaveBeenCalled();
  });

  it('EXITS NON-ZERO when production has a broken environment', async () => {
    stub({ NODE_ENV: 'production', DATABASE_URL: '' });
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);

    await validateEnvOrExit();

    // 1, not 0. An orchestrator reads the exit CODE: zero means "finished
    // its work and stopped", which would make a broken container look
    // like a successful one-off task rather than a failed server.
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits in production when the database is a local one', async () => {
    stub({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://isk:x@127.0.0.1:5432/isk',
      BETTER_AUTH_SECRET: 'a'.repeat(32),
      STRIPE_SECRET_KEY: 'sk_test_x',
    });
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);

    await validateEnvOrExit();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('does NOT kill the dev server for the same mistake', async () => {
    stub({ NODE_ENV: 'development', DATABASE_URL: '' });
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);

    await validateEnvOrExit();

    /*
     * Deliberate asymmetry, and worth stating as its own test.
     *
     * In development the mistake is usually a half-edited .env.local, and
     * the useful response is to print what is wrong and stay up so the
     * next save fixes it. Killing the dev server would mean restarting it
     * by hand to read an error you already have on screen.
     *
     * In production nobody is editing a file; the container is simply
     * wrong and must not take traffic.
     */
    expect(exit).not.toHaveBeenCalled();
  });

  it('reports what was wrong rather than failing silently', async () => {
    stub({ NODE_ENV: 'development', DATABASE_URL: '' });
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    await validateEnvOrExit();

    // Swallowing the error and carrying on would be the worst outcome of
    // all: the server runs, nothing works, and nothing says why.
    expect(logged).toHaveBeenCalled();
  });
});
