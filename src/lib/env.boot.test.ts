/**
 * env.boot.test.ts
 * Tests the real env.ts module: does importing it genuinely stop the
 * process when the environment is wrong?
 *
 * env.test.ts checks the rules in isolation. This file checks that the
 * rules are actually wired into startup, which is a different claim. A
 * perfect schema that nothing calls protects nobody.
 *
 * Each case stubs process.env, resets the module registry so env.ts runs
 * again, and imports it fresh.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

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

/** Imports env.ts with the given environment. Resolves or rejects. */
async function bootWith(
  overrides: Record<string, string>,
): Promise<{ booted: boolean; message: string }> {
  vi.resetModules();
  // An empty string counts as missing, because env.ts sets
  // emptyStringAsUndefined.
  for (const [key, value] of Object.entries({ ...VALID, ...overrides })) {
    vi.stubEnv(key, value);
  }
  try {
    await import('./env');
    return { booted: true, message: '' };
  } catch (error) {
    return { booted: false, message: (error as Error).message };
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('application startup', () => {
  it('boots with a valid local environment', async () => {
    const result = await bootWith({});
    expect(result.booted).toBe(true);
  });

  it('refuses to boot when DATABASE_URL is missing', async () => {
    const result = await bootWith({ DATABASE_URL: '' });
    expect(result.booted).toBe(false);
    expect(result.message).toMatch(/Invalid environment variables/);
  });

  it('refuses to boot when SMTP_PORT is not a number', async () => {
    const result = await bootWith({ SMTP_PORT: 'not-a-port' });
    expect(result.booted).toBe(false);
  });

  it('refuses to boot when the site url is malformed', async () => {
    const result = await bootWith({ NEXT_PUBLIC_SITE_URL: 'localhost' });
    expect(result.booted).toBe(false);
  });

  /* The case this whole module exists to prevent. */
  it('refuses to boot with a LIVE Stripe key outside production', async () => {
    const result = await bootWith({ STRIPE_SECRET_KEY: 'sk_live_DANGER' });
    expect(result.booted).toBe(false);
    expect(result.message).toMatch(/LIVE key/);
  });

  it('boots with a test-mode Stripe key', async () => {
    const result = await bootWith({ STRIPE_SECRET_KEY: 'sk_test_fine' });
    expect(result.booted).toBe(true);
  });

  it('can be told to skip validation, for lint and image builds', async () => {
    const result = await bootWith({
      DATABASE_URL: '',
      SKIP_ENV_VALIDATION: 'true',
    });
    expect(result.booted).toBe(true);
  });
});

/*
 * These two cases exist because of a real failure.
 *
 * `next build` runs with NODE_ENV=production and loads every route module,
 * which imports env.ts. SKIP_ENV_VALIDATION skipped the schema parse but
 * not the cross-variable invariants, so the build died on
 * "Refusing to start in production without: BETTER_AUTH_SECRET,
 * STRIPE_SECRET_KEY" — a rule about running a server, applied to compiling
 * one.
 *
 * The old skip test above hid it: it removed DATABASE_URL, which the parse
 * catches, so it never reached the invariants at all. A test can pass for
 * the wrong reason and leave the gap it was meant to close.
 */
describe('building is not booting', () => {
  /** What `next build` and `docker build` actually look like. */
  const PRODUCTION_BUILD = {
    NODE_ENV: 'production',
    SKIP_ENV_VALIDATION: 'true',
    NEXT_PUBLIC_SITE_URL: 'https://infotechskills.com',
  };

  it('compiles for production without any server secrets', async () => {
    const result = await bootWith(PRODUCTION_BUILD);
    expect(result.booted).toBe(true);
  });

  /*
   * The other half of the claim. Skipping must be something the build opts
   * into, never the default — otherwise the guard is gone everywhere.
   */
  it('still refuses to RUN in production without them', async () => {
    const result = await bootWith({
      ...PRODUCTION_BUILD,
      SKIP_ENV_VALIDATION: '',
      DATABASE_URL: 'postgresql://isk:pw@db.internal:5432/isk',
    });
    expect(result.booted).toBe(false);
    expect(result.message).toMatch(/BETTER_AUTH_SECRET, STRIPE_SECRET_KEY/);
  });
});
