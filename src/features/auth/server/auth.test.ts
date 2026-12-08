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

describe('googleIsConfigured', () => {
  /*
   * This decides two things at once — whether the OAuth endpoint exists
   * and whether the button exists — so it is the one function that keeps
   * those two answers the same. Tested directly rather than through the
   * pages, because the pages can only show that they agreed on the day the
   * test was written.
   */
  it('is off when neither credential is set', () => {
    const { googleIsConfigured } = freshAuth(BASE_ENV);
    expect(googleIsConfigured()).toBe(false);
  });

  it('is on when both are set', () => {
    const { googleIsConfigured } = freshAuth({
      ...BASE_ENV,
      GOOGLE_CLIENT_ID: '123.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-abc',
    });

    expect(googleIsConfigured()).toBe(true);
  });

  it.each([
    ['only the id', { GOOGLE_CLIENT_ID: '123.apps.googleusercontent.com' }],
    ['only the secret', { GOOGLE_CLIENT_SECRET: 'GOCSPX-abc' }],
  ])('is off with %s', (_label, partial) => {
    /*
     * env.schema.ts refuses to start on half a pair, so this state should
     * never reach here. It is checked anyway: a guard that depends on a
     * rule enforced in another file breaks silently the day that rule
     * moves, and "silently" here means registering an OAuth endpoint with
     * a blank secret.
     */
    const { googleIsConfigured } = freshAuth({ ...BASE_ENV, ...partial });
    expect(googleIsConfigured()).toBe(false);
  });
});

describe('the Google provider registration', () => {
  /*
   * Why this is asserted on the built instance rather than on the config
   * object: Better Auth registers an HTTP endpoint for every provider it
   * is handed, and a provider registered with a blank client id is worse
   * than an absent one. /api/auth/sign-in/social would exist, answer, and
   * fail at Google with an error none of our pages ever see. Absent means
   * the route 404s, which is at least the truth.
   */
  it('registers no social provider when Google is not configured', () => {
    const { getAuth } = freshAuth(BASE_ENV);
    const auth = getAuth();

    expect(auth.options.socialProviders).toBeUndefined();
  });

  it('registers Google with the configured credentials', () => {
    const { getAuth } = freshAuth({
      ...BASE_ENV,
      GOOGLE_CLIENT_ID: '123.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-abc',
    });

    const google = getAuth().options.socialProviders?.google;

    expect(google?.clientId).toBe('123.apps.googleusercontent.com');
    expect(google?.clientSecret).toBe('GOCSPX-abc');
  });
});

describe('account linking', () => {
  /*
   * ── The takeover these assertions are about ────────────────────────────
   *
   *   1. an attacker signs up with ada@gmail.com and a password of their
   *      choosing, and never confirms the address
   *   2. Ada later signs in with Google, which genuinely owns that address
   *   3. if Google's identity is linked into the attacker's existing row,
   *      the attacker's password now opens Ada's account
   *
   * Better Auth's defaults block it, which is exactly why these are
   * pinned: a default is a decision somebody else made, it can change in a
   * minor release, and nothing in our code would look different the day it
   * did.
   */
  function options() {
    const { getAuth } = freshAuth({
      ...BASE_ENV,
      GOOGLE_CLIENT_ID: '123.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'GOCSPX-abc',
    });

    return getAuth().options.account;
  }

  it('never links accounts with different email addresses', () => {
    /*
     * The single most dangerous setting available here. With this on,
     * "link my account to victim@example.com" becomes a request somebody
     * can make, and the answer is yes.
     */
    expect(options()?.accountLinking?.allowDifferentEmails).toBe(false);
  });

  it('does not treat Google as a trusted provider', () => {
    /*
     * Deliberately absent, and the reasoning is the opposite of what the
     * name suggests. Trusting a provider SKIPS the email-verification gate
     * on linking. Google supplies an `email_verified` claim, so it passes
     * that gate honestly — trusting it would remove a safeguard in
     * exchange for nothing.
     *
     * The cast is needed because the key really is absent: TypeScript
     * infers the literal type of the object we wrote, which has no
     * `trustedProviders` at all, so reading it is an error rather than
     * `undefined`. That is a pleasing thing to have to work around — the
     * compiler is agreeing with the assertion — but the test still has to
     * read the built config, because the point is to catch the day
     * somebody ADDS the key.
     */
    const linking = options()?.accountLinking as
      | { trustedProviders?: unknown }
      | undefined;

    expect(linking?.trustedProviders ?? []).not.toContain('google');
  });

  it('does not let the last account be unlinked', () => {
    expect(options()?.accountLinking?.allowUnlinkingAll).toBe(false);
  });

  it('encrypts the provider tokens before storing them', () => {
    /*
     * Off by default in Better Auth, so Google's access and refresh tokens
     * would sit in the accounts table as readable text. We never call a
     * Google API and have no use for them — but a refresh token is a
     * long-lived key to somebody's Google account, not merely to ours, and
     * a leak of our database should not escalate into a leak of their
     * mail.
     */
    expect(options()?.encryptOAuthTokens).toBe(true);
  });
});

describe('the rate limiter', () => {
  /*
   * ── The failure these assertions are about ─────────────────────────────
   *
   * Found by CI, in the production container, after fifty-nine tests
   * passed: the account page rendered correctly for the signed-in user
   * while the header beside it said "Sign in".
   *
   *   1. account-menu.tsx reads the session in the BROWSER, by design, so
   *      every page stays cacheable - about three get-session requests per
   *      page view
   *   2. Better Auth allows 100 per 60s, keyed on CLIENT IP
   *   3. past that it answers 429
   *   4. the client cannot tell "refused" from "nobody is signed in", so
   *      it reports no session and the header draws the signed-out state
   *
   * One office, campus or carrier NAT shares a single bucket, so this is a
   * production bug the suite merely exposed.
   *
   * Why this is pinned when this file's own header argues against unit
   * testing configuration - and the argument is a good one, since
   * `expect(x).toBe('lax')` beside `sameSite: 'lax'` only proves two lines
   * agree. Two reasons it is different:
   *
   *   - the regression is INVISIBLE in development. Better Auth switches
   *     the limiter off when NODE_ENV is not production, so removing this
   *     exemption breaks nothing any developer would see, and the next
   *     person to learn about it would be a customer behind a NAT.
   *   - the number it protects against is Better Auth's DEFAULT. As the
   *     account-linking block above puts it: a default is a decision
   *     somebody else made, it can change in a minor release, and nothing
   *     in our code would look different the day it did.
   */
  function rateLimit() {
    const { getAuth } = freshAuth(BASE_ENV);
    return getAuth().options.rateLimit;
  }

  it('does not rate limit the session read', () => {
    /*
     * `false` specifically, not merely a generous number. Better Auth
     * reads it as "no rule applies to this path" - verified in
     * node_modules/better-auth/dist/api/rate-limiter/index.mjs, where a
     * resolved rule of `false` returns null and skips the check. Any
     * number instead would keep the same failure mode and only change how
     * large a group has to share an IP before it bites.
     */
    expect(rateLimit()?.customRules?.['/get-session']).toBe(false);
  });

  it('still limits the paths where a credential is guessed', () => {
    /*
     * The other half of the decision, and the reason the exemption above
     * is narrow rather than `rateLimit: { enabled: false }`. These are the
     * paths where repetition is an attack rather than a page view: each
     * one either accepts a password or sends mail to an address somebody
     * else owns.
     *
     * The env values are supplied explicitly rather than left to BASE_ENV.
     * The first version of this test asserted `max: expect.any(Number)`
     * and failed, because BASE_ENV omits them and the `env` module is
     * MOCKED in this file - so the defaults that env.schema.ts guarantees
     * in the real application never apply here. Passing them in is both
     * honest about that and a stronger assertion: it pins the wiring from
     * environment variable to rule, which `any(Number)` would not have
     * noticed being crossed over.
     */
    const { getAuth } = freshAuth({
      ...BASE_ENV,
      AUTH_CREDENTIAL_MAX_PER_10S: 3,
      AUTH_MAGIC_LINK_MAX_PER_MINUTE: 5,
    });
    const rules = getAuth().options.rateLimit?.customRules ?? {};

    expect(rules['/sign-in/email']).toEqual({ window: 10, max: 3 });
    expect(rules['/sign-up/email']).toEqual({ window: 10, max: 3 });
    expect(rules['/request-password-reset']).toEqual({ window: 60, max: 3 });
  });
});
