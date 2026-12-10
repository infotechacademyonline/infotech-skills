/**
 * env.ts
 * The validated environment, as one typed object. Import `env` from here;
 * never read process.env anywhere else in the application.
 * Called by: database client, Stripe adapter, email sender, auth config.
 *
 * Importing this module validates the environment immediately, so a missing
 * or malformed variable stops the process at startup with a clear list of
 * what is wrong. The rules themselves live in env.schema.ts.
 */
import { createEnv } from '@t3-oss/env-nextjs';
import { assertEnvInvariants, clientSchema, serverSchema } from './env.schema';

/*
 * Compiling the application is not running it.
 *
 * `next build` type checks and bundles the code. To do that it loads every
 * route module, which imports this file — but it never serves a request, so
 * it has no business demanding a database password or a Stripe key. The
 * alternative is giving the build real production secrets, which would mean
 * every CI run and every Docker image build holds credentials it does not
 * need. That is how secrets leak.
 *
 * So the build opts out, and the container opts in: nothing sets this
 * variable when the server actually starts, so a real boot with a broken
 * environment still fails immediately and loudly.
 *
 * One constant, used by both the schema parse and the invariants below. When
 * these were two separate expressions, the parse was skipped during the
 * build and the invariants were not, so `next build` died on a rule meant
 * for a running production server.
 */
const skipValidation = process.env.SKIP_ENV_VALIDATION === 'true';

export const env = createEnv({
  server: serverSchema,
  client: clientSchema,

  /*
   * Next.js replaces NEXT_PUBLIC_ variables by scanning the source for the
   * literal text `process.env.NEXT_PUBLIC_X`, so this mapping has to be
   * written out in full. A loop would compile and then be empty in the
   * browser bundle.
   */
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    EMAIL_FROM: process.env.EMAIL_FROM,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASSWORD: process.env.SMTP_PASSWORD,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    AUTH_MAGIC_LINK_MAX_PER_MINUTE: process.env.AUTH_MAGIC_LINK_MAX_PER_MINUTE,
    AUTH_CREDENTIAL_MAX_PER_10S: process.env.AUTH_CREDENTIAL_MAX_PER_10S,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_REGION: process.env.S3_REGION,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_PUBLIC_ENDPOINT: process.env.S3_PUBLIC_ENDPOINT,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  },

  // Treat "" as missing. Otherwise an empty line in .env quietly satisfies
  // a required string check.
  emptyStringAsUndefined: true,

  /*
   * Linting, type checking and the Docker image build all run without a
   * real environment. Validation still runs in CI's test job, where the
   * workflow provides the variables.
   */
  skipValidation,

  onValidationError: (issues) => {
    console.error('Invalid environment variables:');
    for (const issue of issues) {
      console.error(`  ${issue.path?.join('.') ?? '(root)'}: ${issue.message}`);
    }
    throw new Error('Invalid environment variables. See the list above.');
  },
});

// Rules that need more than one variable at a time, such as "a live Stripe
// key is only allowed when NODE_ENV really is production". Skipped alongside
// the parse above, for the reason given there.
if (!skipValidation) {
  /*
   * NEXT_PHASE comes from Next.js, not from us: it is 'phase-production-build'
   * while `next build` runs. See assertEnvInvariants for why the build is
   * exempt from the production-only checks.
   */
  assertEnvInvariants({ ...env, NEXT_PHASE: process.env.NEXT_PHASE });
}
