/**
 * env.test.ts
 * Tests the environment schemas and cross-variable invariants.
 *
 * Imports env.schema.ts, never env.ts. env.ts validates the real
 * process.env the moment it is imported, so a test importing it would
 * check the machine it happens to run on instead of the case under test.
 */
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  assertEnvInvariants,
  CREDENTIAL_DEFAULT_MAX_PER_10S,
  clientSchema,
  MAGIC_LINK_DEFAULT_MAX_PER_MINUTE,
  serverSchema,
} from './env.schema';

const server = z.object(serverSchema);
const client = z.object(clientSchema);

/** The smallest server environment that should be accepted. */
const validServer = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://isk:isk_local_dev@127.0.0.1:5432/isk_dev',
  REDIS_URL: 'redis://127.0.0.1:6379',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  EMAIL_FROM: 'Infotech Skills <no-reply@infotechskills.test>',
};

describe('server schema', () => {
  it('accepts the local development environment', () => {
    expect(() => server.parse(validServer)).not.toThrow();
  });

  it('turns SMTP_PORT into a real number, not the string it arrives as', () => {
    const parsed = server.parse(validServer);
    expect(parsed.SMTP_PORT).toBe(1025);
    expect(typeof parsed.SMTP_PORT).toBe('number');
  });

  it('defaults NODE_ENV and S3_REGION so callers never see undefined', () => {
    const { NODE_ENV, ...withoutNodeEnv } = validServer;
    const parsed = server.parse(withoutNodeEnv);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.S3_REGION).toBe('us-east-1');
  });

  it('rejects a missing database url', () => {
    const { DATABASE_URL, ...withoutDb } = validServer;
    expect(() => server.parse(withoutDb)).toThrow();
  });

  it('rejects a database url for the wrong engine', () => {
    expect(() =>
      server.parse({ ...validServer, DATABASE_URL: 'mysql://localhost/isk' }),
    ).toThrow(/PostgreSQL/);
  });

  it('rejects a port that is not a positive whole number', () => {
    expect(() => server.parse({ ...validServer, SMTP_PORT: 'abc' })).toThrow();
    expect(() => server.parse({ ...validServer, SMTP_PORT: '-1' })).toThrow();
    expect(() => server.parse({ ...validServer, SMTP_PORT: '25.5' })).toThrow();
  });

  it('rejects an auth secret too short to be worth having', () => {
    expect(() =>
      server.parse({ ...validServer, BETTER_AUTH_SECRET: 'short' }),
    ).toThrow(/at least 32/);
  });

  it('rejects Stripe keys that are not Stripe keys', () => {
    expect(() =>
      server.parse({ ...validServer, STRIPE_SECRET_KEY: 'hunter2' }),
    ).toThrow();
    expect(() =>
      server.parse({ ...validServer, STRIPE_WEBHOOK_SECRET: 'nope' }),
    ).toThrow();
  });

  it('accepts a valid test-mode Stripe key', () => {
    const parsed = server.parse({
      ...validServer,
      STRIPE_SECRET_KEY: 'sk_test_abc123',
    });
    expect(parsed.STRIPE_SECRET_KEY).toBe('sk_test_abc123');
  });

  it('rejects an unknown NODE_ENV such as "staging"', () => {
    expect(() =>
      server.parse({ ...validServer, NODE_ENV: 'staging' }),
    ).toThrow();
  });
});

describe('client schema', () => {
  it('requires a valid site url', () => {
    expect(() =>
      client.parse({ NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }),
    ).not.toThrow();
    expect(() => client.parse({ NEXT_PUBLIC_SITE_URL: 'localhost' })).toThrow();
    expect(() => client.parse({})).toThrow();
  });

  it('only accepts a publishable key, never a secret one', () => {
    expect(() =>
      client.parse({
        NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'sk_test_abc',
      }),
    ).toThrow();
  });
});

describe('assertEnvInvariants', () => {
  const base = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://isk@127.0.0.1:5432/isk_dev',
  };

  it('allows a normal development environment', () => {
    expect(() => assertEnvInvariants(base)).not.toThrow();
  });

  it('allows a test-mode Stripe key in development', () => {
    expect(() =>
      assertEnvInvariants({ ...base, STRIPE_SECRET_KEY: 'sk_test_abc' }),
    ).not.toThrow();
  });

  /*
   * The reason this module exists. A live key outside production means real
   * money moving on a developer's laptop.
   */
  it('refuses to start with a LIVE Stripe key outside production', () => {
    expect(() =>
      assertEnvInvariants({ ...base, STRIPE_SECRET_KEY: 'sk_live_abc' }),
    ).toThrow(/LIVE key/);
  });

  it('refuses a live key in the test environment too', () => {
    expect(() =>
      assertEnvInvariants({
        ...base,
        NODE_ENV: 'test',
        STRIPE_SECRET_KEY: 'sk_live_abc',
      }),
    ).toThrow(/LIVE key/);
  });

  it('allows a live key when NODE_ENV really is production', () => {
    expect(() =>
      assertEnvInvariants({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://isk@db.internal:5432/isk',
        STRIPE_SECRET_KEY: 'sk_live_abc',
        STRIPE_WEBHOOK_SECRET: 'whsec_live_abc',
        BETTER_AUTH_SECRET: 'a'.repeat(32),
      }),
    ).not.toThrow();
  });

  describe('the Google credential pair', () => {
    /*
     * Half a pair is the only state worth a test here, and it is worth one
     * because of how it fails without this rule: the app boots, the
     * sign-in page sees a client id and renders the button, and every
     * click lands on Google's own error page about a bad secret. Nobody
     * files that as a bug — they give up on signing in.
     *
     * Enforced in every environment, not only production, because the
     * person most likely to paste one of two values is the one setting
     * this up on a laptop for the first time.
     */
    it('accepts both credentials together', () => {
      expect(() =>
        assertEnvInvariants({
          ...base,
          GOOGLE_CLIENT_ID: '123.apps.googleusercontent.com',
          GOOGLE_CLIENT_SECRET: 'GOCSPX-abc',
        }),
      ).not.toThrow();
    });

    it('accepts neither, because Google sign-in is optional', () => {
      // The store works without it. A missing pair turns the button off;
      // it must not stop the app.
      expect(() => assertEnvInvariants(base)).not.toThrow();
    });

    it('refuses an id with no secret, and names the missing one', () => {
      expect(() =>
        assertEnvInvariants({
          ...base,
          GOOGLE_CLIENT_ID: '123.apps.googleusercontent.com',
        }),
      ).toThrow(/GOOGLE_CLIENT_SECRET is not/);
    });

    it('refuses a secret with no id, and names the missing one', () => {
      /*
       * The mirror case, and not redundant: an implementation that checked
       * only "id without secret" would pass the test above and let this
       * one through, leaving the button switched off with a secret sitting
       * in the environment looking like it should work.
       */
      expect(() =>
        assertEnvInvariants({ ...base, GOOGLE_CLIENT_SECRET: 'GOCSPX-abc' }),
      ).toThrow(/GOOGLE_CLIENT_ID is not/);
    });

    it('says how to turn Google sign-in off', () => {
      // The error is the only interface this failure has. "Invalid
      // configuration" would leave somebody guessing whether they must
      // now go and create a Google project.
      expect(() =>
        assertEnvInvariants({ ...base, GOOGLE_CLIENT_SECRET: 'GOCSPX-abc' }),
      ).toThrow(/leave both unset/);
    });
  });

  it('refuses production without the secrets it cannot work without', () => {
    expect(
      () =>
        assertEnvInvariants({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://isk@db.internal:5432/isk',
        }),
      /*
       * The exact list, in order, rather than a substring. A regex that
       * merely matches the first two names keeps passing when a third
       * requirement is added and then forgotten - which is precisely what
       * happened when STRIPE_WEBHOOK_SECRET joined in 3.3.
       */
    ).toThrow(
      'Refusing to start in production without: BETTER_AUTH_SECRET, ' +
        'STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET',
    );
  });

  it('refuses a production SERVER pointed at a local database', () => {
    expect(() =>
      assertEnvInvariants({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://isk@127.0.0.1:5432/isk_dev',
        STRIPE_SECRET_KEY: 'sk_live_abc',
        STRIPE_WEBHOOK_SECRET: 'whsec_live_abc',
        BETTER_AUTH_SECRET: 'a'.repeat(32),
      }),
    ).toThrow(/points at localhost/);
  });

  /*
   * `next build` runs with NODE_ENV=production, and it prerenders pages that
   * read the database. Without this exemption the two checks above fired on
   * every build, so `pnpm build` could not run on a laptop or in CI at all.
   *
   * The pair of tests below is the point: the exemption has to be narrow.
   * The first proves the build gets through; the second proves that the
   * same environment is still refused once the phase is gone, which is what
   * the deployed server sees. One without the other would let a real
   * misconfiguration past.
   */
  const BUILD = 'phase-production-build';

  it('allows the production BUILD with no secrets and a local database', () => {
    expect(() =>
      assertEnvInvariants({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://isk@127.0.0.1:5432/isk_dev',
        NEXT_PHASE: BUILD,
      }),
    ).not.toThrow();
  });

  it('refuses that same environment when the build phase is over', () => {
    expect(() =>
      assertEnvInvariants({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://isk@127.0.0.1:5432/isk_dev',
      }),
    ).toThrow();
  });

  /*
   * The live-key guard is NOT exempt. A build is the one moment a live key
   * could be baked into something, and the check costs nothing.
   */
  it('still refuses a LIVE Stripe key during a development build', () => {
    expect(() =>
      assertEnvInvariants({
        ...base,
        STRIPE_SECRET_KEY: 'sk_live_abc',
        NEXT_PHASE: BUILD,
      }),
    ).toThrow(/LIVE key/);
  });

  /*
   * The magic-link rate limit.
   *
   * These tests exist because the variable that controls it is a security
   * control with a test-only reason to be raised, which is the exact
   * shape of thing that gets widened once for a good reason and then
   * never put back. So the default is pinned by a test, and widening it
   * in production is required to be loud.
   */
  describe('the magic-link rate limit', () => {
    const prod = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://isk@db:5432/isk',
      BETTER_AUTH_SECRET: 'x'.repeat(32),
      STRIPE_SECRET_KEY: 'sk_live_abc',
      STRIPE_WEBHOOK_SECRET: 'whsec_live_abc',
    };

    it('says nothing when production runs the shipped default', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      assertEnvInvariants({
        ...prod,
        AUTH_MAGIC_LINK_MAX_PER_MINUTE: MAGIC_LINK_DEFAULT_MAX_PER_MINUTE,
      });

      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('warns for the credential limit too, naming it', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      assertEnvInvariants({ ...prod, AUTH_CREDENTIAL_MAX_PER_10S: 120 });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatch(/AUTH_CREDENTIAL_MAX_PER_10S/);
      warn.mockRestore();
    });

    it('warns once per widened limit, not once for both', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      assertEnvInvariants({
        ...prod,
        AUTH_MAGIC_LINK_MAX_PER_MINUTE: 120,
        AUTH_CREDENTIAL_MAX_PER_10S: 120,
      });

      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });

    it('warns, with the number, when production widens it', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      assertEnvInvariants({
        ...prod,
        AUTH_MAGIC_LINK_MAX_PER_MINUTE: 120,
      });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatch(/120/);
      expect(warn.mock.calls[0]?.[0]).toMatch(/AUTH_MAGIC_LINK_MAX_PER_MINUTE/);
      warn.mockRestore();
    });

    /*
     * Not a nitpick. The container CI drives runs NODE_ENV=production and
     * is the one place that legitimately raises this, so a refusal here
     * would break the case the variable was added for. The warning is the
     * whole safeguard; if it ever became a throw, this test says so.
     */
    it('warns rather than refusing, so the container can still boot', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      expect(() =>
        assertEnvInvariants({
          ...prod,
          AUTH_MAGIC_LINK_MAX_PER_MINUTE: 10_000,
        }),
      ).not.toThrow();

      warn.mockRestore();
    });

    it('stays quiet outside production, where the limiter is off anyway', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      assertEnvInvariants({
        ...base,
        AUTH_MAGIC_LINK_MAX_PER_MINUTE: 10_000,
      });

      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });
});

describe('the magic-link rate limit variable', () => {
  it('defaults to the shipped limit when nothing sets it', () => {
    const parsed = server.parse(validServer);
    expect(parsed.AUTH_MAGIC_LINK_MAX_PER_MINUTE).toBe(
      MAGIC_LINK_DEFAULT_MAX_PER_MINUTE,
    );
  });

  it('is five, and a test has to be edited to change that', () => {
    expect(MAGIC_LINK_DEFAULT_MAX_PER_MINUTE).toBe(5);
  });

  /*
   * Three is not our number - it is Better Auth's own built-in rule for
   * /sign-in*, /sign-up*, /change-password* and /change-email*. Pinning it
   * here means that if a future version of the library changes its default,
   * our `customRules` override silently stops matching it and this test is
   * the thing that notices.
   */
  it('matches the Better Auth default of three per ten seconds', () => {
    expect(CREDENTIAL_DEFAULT_MAX_PER_10S).toBe(3);
  });

  it('defaults the credential limit when nothing sets it', () => {
    const parsed = server.parse(validServer);
    expect(parsed.AUTH_CREDENTIAL_MAX_PER_10S).toBe(
      CREDENTIAL_DEFAULT_MAX_PER_10S,
    );
  });

  it('coerces the credential limit from its string form', () => {
    const parsed = server.parse({
      ...validServer,
      AUTH_CREDENTIAL_MAX_PER_10S: '120',
    });
    expect(parsed.AUTH_CREDENTIAL_MAX_PER_10S).toBe(120);
  });

  it('coerces the string an environment variable actually arrives as', () => {
    const parsed = server.parse({
      ...validServer,
      AUTH_MAGIC_LINK_MAX_PER_MINUTE: '120',
    });
    expect(parsed.AUTH_MAGIC_LINK_MAX_PER_MINUTE).toBe(120);
    expect(typeof parsed.AUTH_MAGIC_LINK_MAX_PER_MINUTE).toBe('number');
  });

  it.each(['0', '-1', '2.5', 'lots'])('refuses %s', (value) => {
    expect(() =>
      server.parse({ ...validServer, AUTH_MAGIC_LINK_MAX_PER_MINUTE: value }),
    ).toThrow();
  });
});
