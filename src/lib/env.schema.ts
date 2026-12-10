/**
 * env.schema.ts
 * The shape every environment variable must have, and the rules that span
 * more than one of them. Pure definitions with no side effects.
 * Called by: src/lib/env.ts, and the tests.
 *
 * This file is deliberately separate from env.ts. env.ts validates the real
 * process.env the moment it is imported, which is correct for the running
 * application and useless for tests: importing it from a test would check
 * the developer's own machine rather than the cases being tested. Keeping
 * the rules pure here makes them testable in isolation.
 *
 * Why any of this exists (blueprint section 13: "Zod on every form, action,
 * route, webhook and env variable"):
 *
 *   process.env.DATABSE_URL       // typo, undefined, no error until runtime
 *   process.env.SMTP_PORT         // string "1025", not the number you want
 *   process.env.STRIPE_SECRET_KEY // might be empty, might be a LIVE key
 *
 * Validating at boot turns all of those into one clear error on startup,
 * instead of a crash at 2am in the middle of someone's checkout.
 */
import { z } from 'zod';

/**
 * Magic-link requests allowed per client IP per minute.
 *
 * Declared here, once, because three places need to agree on it: the Zod
 * default below, the production warning in `assertEnvInvariants`, and the
 * Better Auth plugin that enforces it. Two copies of a number like this
 * drift, and the drift is silent - the limit says one thing and the
 * warning threshold says another.
 *
 * Five is also the magic-link plugin's own default, so this is the shipped
 * behaviour written down rather than a change to it.
 */
export const MAGIC_LINK_DEFAULT_MAX_PER_MINUTE = 5;

/**
 * Sign-in / sign-up attempts allowed per client IP per ten seconds.
 *
 * Three is Better Auth's own built-in number for anything starting with
 * /sign-in, /sign-up, /change-password or /change-email, and this is it
 * written down rather than changed. Same reasoning as the constant above:
 * the Zod default, the production warning and the `customRules` entry in
 * auth.ts all have to agree, so the number lives in one place.
 */
export const CREDENTIAL_DEFAULT_MAX_PER_10S = 3;

/**
 * Variables that stay on the server. These may hold secrets. Reading one
 * from a Client Component is a build error, which is the point.
 */
export const serverSchema = {
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .startsWith(
      'postgres',
      'DATABASE_URL must be a PostgreSQL connection string',
    ),

  /*
   * OPTIONAL, and that is a correction rather than a relaxation.
   *
   * Nothing in src/ reads this yet - the cache container runs with no
   * client, which is already recorded as a known deviation. Requiring it
   * meant a deployment had to buy and wire up a Redis that no line of code
   * would ever talk to, and the first real deployment hit exactly that.
   *
   * A required variable should mean "this cannot work without it". The day
   * something stores sessions or rate limits here, this goes back to
   * required - and that change will be a one-line diff with a reason.
   */
  REDIS_URL: z.string().min(1).optional(),

  // Mail. Locally these point at Mailpit; in production at Resend or SES.
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  EMAIL_FROM: z.string().min(1),

  /*
   * Optional, because Mailpit wants no credentials and rejects an auth
   * block it did not ask for. A real relay requires both, so the mailer
   * sends them only when both are present — one without the other is a
   * half-configured relay that fails on the first message.
   */
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),

  /*
   * Everything below is not wired up yet. Optional for now so the app boots
   * during phase 0, then required in production by the refinement at the
   * bottom of this file. An optional variable that is silently missing in
   * production is how outages happen.
   */
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters')
    .optional(),
  BETTER_AUTH_URL: z.url().optional(),

  /*
   * Google sign-in. Optional, and meant to stay optional: the store works
   * perfectly without it, so a missing pair disables the button rather
   * than stopping the app. See the pairing rule in assertEnvInvariants —
   * ONE of these without the other is the failure worth catching, because
   * it looks configured and is not.
   *
   * The client id is not a secret (it is in the redirect URL every visitor
   * sees); the secret is. Neither is validated for shape beyond being a
   * string: Google's id format has changed before, and a regex that
   * rejects a valid new one would be a self-inflicted outage.
   */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  /*
   * How many magic-link requests one client IP may make per minute.
   *
   * Five is the product decision and the default; this variable exists so
   * the end-to-end suite can raise it, and for no other reason.
   *
   * Why it has to exist at all. Better Auth's limiter is off in
   * development and on in production, and it keys its buckets on IP and
   * path - not on the email address. The whole E2E suite reaches the
   * container from a single address, and the rule covers requesting a link
   * AND clicking it, so forty-odd tests signing in share an allowance of
   * two and a half sign-ins a minute. The suite passed for weeks against
   * `pnpm dev`, where the limiter is disabled, and returned 429s the first
   * time CI ran it against the real image.
   *
   * The alternative was to loosen the shipped limit so the tests fit
   * inside it. That is backwards: a real person does not sign in twenty
   * times a minute from one address, so the test suite is the unrealistic
   * party and the test environment is the thing that should bend.
   *
   * Hence the shape of this: production keeps five whether or not anyone
   * sets the variable, CI sets it high for the container it drives, and
   * `assertEnvInvariants` warns loudly if a production deployment ever
   * raises it - because that is a security control being widened, and it
   * should never happen quietly.
   */
  AUTH_MAGIC_LINK_MAX_PER_MINUTE: z.coerce
    .number()
    .int('AUTH_MAGIC_LINK_MAX_PER_MINUTE must be a whole number')
    .positive('AUTH_MAGIC_LINK_MAX_PER_MINUTE must be greater than zero')
    .default(MAGIC_LINK_DEFAULT_MAX_PER_MINUTE),

  /*
   * Sign-in and sign-up attempts allowed per client IP per ten seconds.
   *
   * Three is Better Auth's own default and what production runs. Raised
   * only by the end-to-end suite, for the same reason as the magic-link
   * limit: every test arrives from one address, so one allowance is shared
   * across all of them, and the counter does not reset until a full window
   * passes with no requests at all.
   *
   * This one is the stricter of the two in practice. Three per ten seconds
   * is a sensible brute-force limit for a login form and a bad fit for a
   * test that signs in four times in a row on purpose.
   */
  AUTH_CREDENTIAL_MAX_PER_10S: z.coerce
    .number()
    .int('AUTH_CREDENTIAL_MAX_PER_10S must be a whole number')
    .positive('AUTH_CREDENTIAL_MAX_PER_10S must be greater than zero')
    .default(CREDENTIAL_DEFAULT_MAX_PER_10S),

  STRIPE_SECRET_KEY: z.string().startsWith('sk_').optional(),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),

  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ENDPOINT: z.url().optional(),
  /*
   * Only for a split-horizon setup: the endpoint a signed URL must name
   * because the CUSTOMER'S BROWSER will follow it, when that is not the
   * endpoint the application itself talks to. Inside Docker compose the
   * app reaches the bucket at http://storage:4566 and the browser cannot
   * resolve that name at all. Unset in production, where both are one
   * public hostname.
   */
  S3_PUBLIC_ENDPOINT: z.url().optional(),
};

/**
 * Variables sent to the browser. Next.js inlines anything prefixed with
 * NEXT_PUBLIC_ into the JavaScript bundle at build time, so these are
 * public facts, visible to anyone who opens devtools. Never a secret.
 */
export const clientSchema = {
  NEXT_PUBLIC_SITE_URL: z.url(),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().startsWith('pk_').optional(),
};

/**
 * Checks that span more than one variable, run after each has parsed.
 *
 * The live-key guard is the important one. A key beginning `sk_live_` in a
 * developer's .env.local means real cards, real charges, real refunds. This
 * turns that from a silent disaster into a startup failure.
 *
 * Why the build is exempt
 * -----------------------
 * `next build` sets NODE_ENV=production, so the production-only checks
 * below fired during every build. That made `pnpm build` impossible to run
 * on a laptop or in CI: the build prerenders pages that read the database,
 * which means importing this module, which means asserting that the
 * database is NOT localhost - on a machine where localhost is the only
 * database there is. A quality gate nobody can run is not a gate.
 *
 * So the production-only checks are skipped during the build and enforced
 * when the server actually starts. Nothing is weakened: a build serves no
 * requests and takes no payments, and the deployed server still refuses to
 * start without its secrets or against a local database. The checks that
 * matter at build time - the shape of each variable, and the live-key
 * guard - still run.
 *
 * Next.js sets NEXT_PHASE itself; it is not ours to set. Passing it in as
 * an argument rather than reading process.env in here keeps this function
 * pure, which is why it is testable at all.
 */
export function assertEnvInvariants(parsed: {
  NODE_ENV: string;
  STRIPE_SECRET_KEY?: string | undefined;
  STRIPE_WEBHOOK_SECRET?: string | undefined;
  BETTER_AUTH_SECRET?: string | undefined;
  GOOGLE_CLIENT_ID?: string | undefined;
  GOOGLE_CLIENT_SECRET?: string | undefined;
  DATABASE_URL: string;
  NEXT_PHASE?: string | undefined;
  AUTH_MAGIC_LINK_MAX_PER_MINUTE?: number | undefined;
  AUTH_CREDENTIAL_MAX_PER_10S?: number | undefined;
}): void {
  const isBuild = parsed.NEXT_PHASE === 'phase-production-build';
  const isProduction = parsed.NODE_ENV === 'production' && !isBuild;

  /*
   * Both Google credentials or neither, in every environment including the
   * build.
   *
   * Half a pair is the dangerous state because of how it fails: the app
   * boots, the sign-in page decides Google is configured because the id is
   * there, and the button appears — then every click ends on Google's own
   * error page, which says nothing about our missing secret. Nobody
   * reports that as a bug; they just do not sign in.
   *
   * Refusing to start is louder and cheaper. The message names the one
   * that is missing, because being told "the pair is incomplete" when you
   * have just pasted one of them is not help.
   */
  const hasGoogleId = Boolean(parsed.GOOGLE_CLIENT_ID);
  const hasGoogleSecret = Boolean(parsed.GOOGLE_CLIENT_SECRET);

  if (hasGoogleId !== hasGoogleSecret) {
    const missing = hasGoogleId ? 'GOOGLE_CLIENT_SECRET' : 'GOOGLE_CLIENT_ID';
    const present = hasGoogleId ? 'GOOGLE_CLIENT_ID' : 'GOOGLE_CLIENT_SECRET';

    throw new Error(
      `Refusing to start: ${present} is set but ${missing} is not. ` +
        'Google sign-in needs both, or neither — leave both unset to turn ' +
        'it off.',
    );
  }

  if (!isProduction && parsed.STRIPE_SECRET_KEY?.startsWith('sk_live_')) {
    throw new Error(
      'Refusing to start: STRIPE_SECRET_KEY is a LIVE key but NODE_ENV is ' +
        `"${parsed.NODE_ENV}". Use a sk_test_ key outside production.`,
    );
  }

  if (isProduction) {
    const missing = (
      [
        ['BETTER_AUTH_SECRET', parsed.BETTER_AUTH_SECRET],
        ['STRIPE_SECRET_KEY', parsed.STRIPE_SECRET_KEY],
        /*
         * Required from 3.3, when the webhook arrived.
         *
         * Without it `webhooksAreConfigured()` is false, so the endpoint
         * answers 503 to every delivery - which means a production site
         * that can TAKE money and can never FULFIL it. Orders sit pending,
         * customers are charged and see nothing in their library, and
         * nothing anywhere raises its voice; the first report comes from
         * a customer, days later.
         *
         * A server that refuses to start is a far better failure than a
         * shop that silently sells nothing, so this joins the list rather
         * than becoming a warning.
         */
        ['STRIPE_WEBHOOK_SECRET', parsed.STRIPE_WEBHOOK_SECRET],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([name]) => name);

    if (missing.length > 0) {
      throw new Error(
        `Refusing to start in production without: ${missing.join(', ')}`,
      );
    }

    if (parsed.DATABASE_URL.includes('127.0.0.1')) {
      throw new Error(
        'Refusing to start: production DATABASE_URL points at localhost.',
      );
    }

    /*
     * A WARNING, not a refusal, and the distinction is forced on us.
     *
     * The container CI drives runs with NODE_ENV=production - that is the
     * whole point of testing the real image - and it is exactly the thing
     * that has to raise this limit. So throwing here would break the case
     * the variable exists to serve.
     *
     * What is left is to make it impossible to do accidentally and
     * invisible to nobody: a real deployment that widens a rate limit says
     * so on every boot, in its logs, with the number it widened it to. The
     * default is restored by removing the variable.
     */
    const widened = (
      [
        [
          'AUTH_MAGIC_LINK_MAX_PER_MINUTE',
          parsed.AUTH_MAGIC_LINK_MAX_PER_MINUTE,
          MAGIC_LINK_DEFAULT_MAX_PER_MINUTE,
        ],
        [
          'AUTH_CREDENTIAL_MAX_PER_10S',
          parsed.AUTH_CREDENTIAL_MAX_PER_10S,
          CREDENTIAL_DEFAULT_MAX_PER_10S,
        ],
      ] as const
    ).filter(([, value, base]) => value !== undefined && value > base);

    for (const [name, value, base] of widened) {
      console.warn(
        `[env] ${name} is ${value}, above the default of ${base}. These are ` +
          'brute-force and mail-spam controls; a raised limit is expected ' +
          'only on a machine running the end-to-end suite. Unset the ' +
          'variable to restore the default.',
      );
    }
  }
}
