/**
 * auth.ts
 * The Better Auth instance: every decision about how people sign in, in one
 * place.
 * Called by: src/app/api/auth/[...all]/route.ts (the HTTP endpoints),
 * src/features/auth/server/session.ts (reading the current user).
 *
 * `import 'server-only'` is the first line that matters. This module holds
 * the signing secret and opens the database; a Client Component that
 * imported it by accident would be a build error rather than a secret in
 * the browser bundle. We learned that the hard way in phase 1, when a
 * barrel file dragged Node's `diagnostics_channel` into a client bundle.
 *
 * What Better Auth actually is
 * ---------------------------
 * A set of HTTP endpoints plus the database writes behind them. It is not a
 * service and there is no third party: `POST /api/auth/sign-in/magic-link`
 * writes a row to `verifications` and calls our own send function;
 * `GET /api/auth/magic-link/verify` deletes that row and writes one to
 * `sessions`. Everything stays in our Postgres, which is what makes
 * sessions revocable (see src/db/schema/auth.ts).
 */
import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { haveIBeenPwned } from 'better-auth/plugins/haveibeenpwned';
import { magicLink } from 'better-auth/plugins/magic-link';
import { getDb } from '@/db';
import {
  accounts,
  sessions,
  USER_ROLES,
  users,
  verifications,
} from '@/db/schema/auth';
import { env } from '@/lib/env';
import { MIN_PASSWORD_LENGTH } from '../password';
import {
  sendMagicLinkEmail,
  sendResetPasswordEmail,
  sendVerificationEmail,
} from './emails';

/** Fifteen minutes, in seconds. Blueprint section 17. */
const MAGIC_LINK_TTL_SECONDS = 60 * 15;

/**
 * One hour, in seconds, for the two links that are not a sign-in.
 *
 * Longer than a magic link on purpose. A magic link IS a session: fifteen
 * minutes limits how long a stolen one is useful. Confirming an address or
 * choosing a new password is a one-off errand somebody may come back to
 * after lunch, and a link that died while they were away sends them round
 * the loop again for no gain in safety — the reset link still works once,
 * and using it still ends every existing session.
 */
const EMAIL_ACTION_TTL_SECONDS = 60 * 60;

/**
 * The shortest password we accept.
 *
 * Longer than the usual eight. The reasoning, in order:
 *
 *   - composition rules ("one capital, one symbol") are not used at all.
 *     NIST dropped them in SP 800-63B because they push people towards
 *     Password1! and nothing else, and they make a password harder to
 *     remember without making it harder to guess
 *   - the breached-password check below does the work of catching the
 *     passwords that are actually used in attacks, which is a far better
 *     filter than any rule about characters
 *   - what remains is offline cracking, if our hashes ever leak. scrypt
 *     makes that expensive per guess; length is what makes the number of
 *     guesses impossible. Twelve characters is where that curve turns
 *
 * It is friction, and it is the only friction imposed.
 *
 * The number itself lives in ../password.ts, which the browser can read
 * too, so the hint printed under the field cannot drift away from the rule
 * enforced here.
 */

/** Thirty days, in seconds. */
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

/** One day, in seconds. */
const SESSION_REFRESH_SECONDS = 60 * 60 * 24;

/** Five minutes, in seconds. */
const SESSION_COOKIE_CACHE_SECONDS = 60 * 5;

/**
 * Whether Google sign-in is switched on.
 *
 * One source of truth, called from two places that must agree: this
 * config, which decides whether the endpoint exists, and the sign-in page,
 * which decides whether the button exists. A button with no endpoint
 * behind it is a dead end; an endpoint with no button is merely unused, so
 * the two failures are not symmetrical — but both come from asking the
 * question twice in two slightly different ways, which is what this
 * prevents.
 *
 * env.schema.ts refuses to start on half a pair, so by the time this runs,
 * "one is set" is not a state that exists. Both are still checked here,
 * because a guard that relies on a rule enforced in another file is a
 * guard that breaks silently when that rule moves.
 */
export function googleIsConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

function createAuth() {
  /*
   * A missing secret is not a warning. It is the key that signs session
   * cookies: without it Better Auth falls back to a built-in default,
   * which means anyone who has read the library's source can forge a
   * session cookie for any account on the site.
   *
   * env.ts already requires this variable in production. The check is
   * repeated here because the two statements are different: that one says
   * "a production server must have it", this one says "nothing may sign a
   * cookie without it", which also covers a developer who deleted the line
   * from .env.local.
   */
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error(
      'BETTER_AUTH_SECRET is not set. Generate one with `openssl rand -base64 32` ' +
        'and put it in .env.local. Refusing to sign session cookies with a default key.',
    );
  }

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,

    /*
     * Where this site lives, used to build the links inside emails and to
     * check that a request came from us. BETTER_AUTH_URL exists so it can
     * differ from the public site URL behind a proxy; it rarely does.
     */
    baseURL: env.BETTER_AUTH_URL ?? env.NEXT_PUBLIC_SITE_URL,

    database: drizzleAdapter(getDb(), {
      provider: 'pg',

      /*
       * The adapter maps a model name it wants ("user") to a table object
       * we pass. Handing it this object explicitly, rather than letting it
       * rummage through the whole schema barrel, means the four tables it
       * may touch are listed here and the other six are not reachable from
       * inside the auth library at all.
       *
       * usePlural because our tables are `users`, not `user`.
       */
      schema: { users, sessions, accounts, verifications },
      usePlural: true,

      /*
       * Wrap the multi-step writes (create user, then create session) in a
       * transaction. Without it a crash between the two leaves an account
       * nobody can sign into — a row that looks fine and is not.
       */
      transaction: true,
    }),

    advanced: {
      database: {
        /*
         * `false` means "the database generates the id". Better Auth would
         * otherwise insert a random 32-character string, and our `id`
         * columns are `uuid` — the first sign-up would fail on a type
         * error. Postgres fills them from `uuidv7()` instead, so auth rows
         * get the same time-ordered, index-friendly ids as every other
         * table (see src/db/schema/_columns.ts).
         */
        generateId: false,
      },

      /*
       * Blueprint section 17: "secure, httpOnly, SameSite=Lax cookies".
       *
       *   httpOnly   JavaScript cannot read the cookie, so a cross-site
       *              scripting bug cannot steal the session.
       *   sameSite   the browser does not attach it to requests started by
       *              another site, which is what stops cross-site request
       *              forgery. 'lax' rather than 'strict' because a magic
       *              link arrives as a top-level navigation from a mail
       *              client, and 'strict' would withhold the cookie on
       *              exactly that first hop.
       *   secure     HTTPS only. Not in development, where there is no
       *              certificate on localhost and setting it would mean no
       *              cookie at all.
       */
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
        path: '/',
      },
    },

    session: {
      expiresIn: SESSION_TTL_SECONDS,

      /*
       * A session in active use is extended at most once a day. Without a
       * window like this, every request would UPDATE the session row to
       * push its expiry out — a write per page view, on the hottest table
       * in the database.
       */
      updateAge: SESSION_REFRESH_SECONDS,

      cookieCache: {
        /*
         * Keep a signed copy of the session in a cookie for five minutes,
         * so most requests answer "who is this?" from the cookie instead
         * of a database round trip.
         *
         * The trade-off is real and worth knowing: for up to five minutes
         * after a session is revoked, the cached copy still reads as
         * valid. That is acceptable for rendering a name in the header and
         * is NOT acceptable for releasing a file — so the download route
         * in phase 4 will read the session fresh. A cache whose staleness
         * window nobody has written down is how "we revoked that account"
         * turns out to be untrue.
         */
        enabled: true,
        maxAge: SESSION_COOKIE_CACHE_SECONDS,
      },
    },

    user: {
      additionalFields: {
        role: {
          /*
           * The literal list, not `string`, so Better Auth validates the
           * value and the session type comes back as a union rather than
           * an open string. Spread into a mutable array because the
           * library's type wants `Array<string>` and ours is `as const`.
           */
          type: [...USER_ROLES],
          required: false,
          defaultValue: 'customer',

          /*
           * The most important line in this file.
           *
           * `input: false` means a request may never set this field. With
           * it true — the default — the sign-up endpoint would happily
           * accept `{"email": "...", "role": "owner"}` and store it. That
           * is not a theoretical hole: the endpoint is public, it is the
           * first thing anyone probing the site will try, and it would
           * hand out the highest privilege the system has.
           *
           * Roles are therefore changed only by code that writes to the
           * database directly, which today means a SQL statement and in
           * phase 5 means an admin screen with its own audit log.
           */
          input: false,
        },
      },
    },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,

      /*
       * Nobody signs in until the address is confirmed.
       *
       * This closes a real hole rather than a theoretical one. The sign-up
       * form is public and takes any address, so without it I can register
       * YOUR email with a password I choose. You later sign in with a
       * magic link, find an account that works, and never learn that
       * somebody else also holds a working password to it.
       *
       * With this on, that account cannot be signed into at all until
       * somebody opens the confirmation email — which only the real owner
       * of the address can do.
       */
      requireEmailVerification: true,

      /*
       * No session straight after sign-up, because there is nothing to
       * give a session to yet: the address is unconfirmed. Leaving this at
       * its default (true) would create a session the next request would
       * refuse, which looks like a bug.
       */
      autoSignIn: false,

      resetPasswordTokenExpiresIn: EMAIL_ACTION_TTL_SECONDS,

      /*
       * Resetting the password throws out every existing session.
       *
       * The case this is for: somebody else is in the account. Changing
       * the password while their session stays valid does not remove
       * them — it just means they cannot sign in AGAIN, which they have
       * no need to do. "I changed my password" has to mean "and they are
       * out", or the feature is theatre.
       */
      revokeSessionsOnPasswordReset: true,

      sendResetPassword: async ({ user, url }) => {
        await sendResetPasswordEmail({ email: user.email, url });
      },
    },

    emailVerification: {
      expiresIn: EMAIL_ACTION_TTL_SECONDS,
      sendOnSignUp: true,

      /*
       * Also sent when somebody with an unconfirmed address tries to sign
       * in. Without it, a person whose first email was lost to a spam
       * folder has no way forward at all: they cannot sign in, and nothing
       * on the page can send them another one.
       */
      sendOnSignIn: true,

      // Confirming the address is proof enough; making them sign in again
      // immediately afterwards is a step that protects nothing.
      autoSignInAfterVerification: true,

      sendVerificationEmail: async ({ user, url }) => {
        await sendVerificationEmail({ email: user.email, url });
      },
    },

    /*
     * Google sign-in, and only when it is configured.
     *
     * `socialProviders` is spread in conditionally rather than listing
     * google with empty strings, because Better Auth registers an endpoint
     * for every provider it is given. A registered provider with a blank
     * client id is worse than an absent one: /api/auth/sign-in/social
     * exists, answers, and fails at Google with an error our pages never
     * see. Absent means the endpoint 404s, which is the truth.
     *
     * It is read through `googleIsConfigured()` so the sign-in page and
     * this config cannot disagree about whether the button should exist.
     */
    ...(googleIsConfigured()
      ? {
          socialProviders: {
            google: {
              // Non-null assertions are safe behind the guard: it checks
              // both, and env.schema.ts refuses to start on half a pair.
              // biome-ignore lint/style/noNonNullAssertion: guarded above
              clientId: env.GOOGLE_CLIENT_ID!,
              // biome-ignore lint/style/noNonNullAssertion: guarded above
              clientSecret: env.GOOGLE_CLIENT_SECRET!,
            },
          },
        }
      : {}),

    /*
     * Rate limits on the credential endpoints.
     *
     * Better Auth already ships two rules of its own, and they are
     * stricter than anything we would have thought to write:
     *
     *     /sign-in*, /sign-up*, /change-password*, /change-email*
     *         window 10, max 3
     *     /request-password-reset, /forget-password*, ...
     *         window 60, max 3
     *
     * Three attempts per ten seconds is a good limit for a sign-in form
     * and we are not loosening it in production. `customRules` is the
     * supported way to override them, and the numbers below ARE those
     * numbers unless the environment says otherwise.
     *
     * The override exists for the same single caller as the magic-link
     * one: the end-to-end suite, which reaches the container from one
     * address and so shares one allowance across every test. The reset
     * test alone signs in or up four times within a few seconds - create
     * the account, sign in on a second browser, fail with the old
     * password, succeed with the new one - so the fourth request is
     * refused and the test reads it as a wrong password.
     *
     * Remember that none of these windows slide. The counter resets only
     * after a full window with NO requests at all, so a suite that keeps
     * going never gets a reset; see the note in env.schema.ts.
     */
    rateLimit: {
      customRules: {
        /*
         * NOT rate limited, and this is a correctness fix rather than a
         * convenience. Found by CI: one end-to-end test failed in the
         * production container while fifty-nine passed, and the captured
         * DOM showed the page body server-rendered for a signed-in user
         * with the header beside it reading "Sign in".
         *
         * The chain that produces that:
         *
         *   1. account-menu.tsx reads the session in the BROWSER, by
         *      design, so every page stays cacheable. It fires roughly
         *      three get-session requests per page view - measured, not
         *      assumed.
         *   2. Better Auth's default allowance is 100 requests per 60s,
         *      and it is keyed on CLIENT IP, not on the account.
         *   3. Over the limit the endpoint answers 429.
         *   4. The client cannot tell "refused" from "nobody is signed
         *      in", so it reports no session and the header draws the
         *      signed-out state.
         *
         * Measured on the real image: 140 requests in a row returned 110
         * × 200 then 30 × 429.
         *
         * The suite only exposed it. The production bug is worse, because
         * the bucket is per IP: everyone in one office, campus or behind
         * one mobile-carrier NAT shares a single allowance, and at three
         * calls a page view they spend it quickly. Worse still, the note
         * below about `advanced.ipAddress.trustedProxies` means that
         * where no client IP can be resolved EVERY visitor shares one
         * bucket - about thirty page views a minute for the whole site
         * before signed-in people start seeing themselves signed out.
         *
         * Why removing the limit is safe here, rather than raising it:
         * this is an idempotent READ that returns null without a valid
         * cookie. There is no credential to brute force - a session token
         * is 32 bytes of randomness, and guessing one through this
         * endpoint is no cheaper than guessing it anywhere else - and it
         * discloses only what the cookie's holder already has. Any number
         * we picked instead would keep the same failure mode and merely
         * move the population size that triggers it.
         *
         * What this is NOT: a DoS control. Flooding is a real concern and
         * it belongs at the edge, where it can see the whole fleet;
         * Better Auth's limiter is in-memory and per container, so an
         * attacker spreading requests across containers never meets it
         * anyway. Blueprint section 17 puts that at CloudFront and
         * Upstash, and the limits that genuinely protect a credential -
         * sign-in, sign-up, password reset, magic link - stay exactly as
         * they are below.
         */
        '/get-session': false,

        '/sign-in/email': {
          window: 10,
          max: env.AUTH_CREDENTIAL_MAX_PER_10S,
        },
        '/sign-up/email': {
          window: 10,
          max: env.AUTH_CREDENTIAL_MAX_PER_10S,
        },
        '/request-password-reset': {
          window: 60,
          max: env.AUTH_CREDENTIAL_MAX_PER_10S,
        },
      },
    },

    account: {
      /*
       * Encrypt the OAuth tokens before they are stored.
       *
       * Off by default in Better Auth, which means Google's access and
       * refresh tokens sit in the accounts table as readable text. We
       * never call a Google API, so we have no use for them at all — but
       * they are still there, and a refresh token is a long-lived key to
       * somebody's Google account rather than merely to ours. A database
       * leak should not escalate into "and also their Gmail".
       *
       * XChaCha20-Poly1305, keyed from BETTER_AUTH_SECRET. Rotating that
       * secret therefore makes stored tokens unreadable, which for us is
       * acceptable: we do not use them, and the worst case is that a
       * provider token has to be re-issued on the next sign-in.
       */
      encryptOAuthTokens: true,

      accountLinking: {
        /*
         * ── The account-takeover scenario this is about ────────────────
         *
         * One person can arrive at one email address two ways: sign up
         * with a password, or sign in with Google. If those produce two
         * unconnected rows, they get two separate accounts and their
         * purchases are split across them. So linking is on — Better
         * Auth's default — and the question that matters is what counts
         * as proof that the two are the same person.
         *
         * The attack, concretely:
         *
         *   1. the attacker signs up with ada@gmail.com, a password of
         *      their choosing, and never confirms the address
         *   2. Ada later signs in with Google, which really does own
         *      ada@gmail.com
         *   3. if Google's identity is linked into the attacker's row,
         *      the attacker's password now opens Ada's account
         *
         * Two defaults block that, and both are left ON deliberately
         * rather than by accident:
         *
         *   - implicit linking requires the provider's `email_verified`
         *     claim. Google sets it, so this path is available.
         *   - `requireLocalEmailVerified` (default true) additionally
         *     requires OUR row to be confirmed. Step 2.2 made email
         *     confirmation mandatory before a password account can be
         *     used at all, so the attacker's unconfirmed row in step 1 is
         *     never a link target.
         *
         * Note what is NOT set: google is absent from
         * `trustedProviders`. Trusting a provider skips the verification
         * gate, and Google has no need of that — it supplies
         * `email_verified`, so it passes the strict check honestly.
         * Adding it would buy nothing and remove a safeguard.
         */
        allowDifferentEmails: false,

        /*
         * Explicit, though it is also the default. Linking two addresses
         * that are not the same address is the one operation here that
         * genuinely enables takeover: "link my account to
         * victim@example.com" is a request nobody should be able to make.
         *
         * Written out because a default that matters is a default worth
         * being able to see in the file that depends on it.
         */
        allowUnlinkingAll: false,
      },
    },

    plugins: [
      magicLink({
        expiresIn: MAGIC_LINK_TTL_SECONDS,

        /*
         * Store a hash of the token, not the token.
         *
         * The link in the email contains the real token; the database keeps
         * only a hash of it. So a leak of the `verifications` table — a
         * stray backup, a read-only SQL injection, a support engineer with
         * too much access — yields nothing that can be put in a URL. It is
         * the same reasoning as never storing passwords, applied to a
         * credential that is live for fifteen minutes.
         */
        storeToken: 'hashed',

        /*
         * A magic link signs people up as well as in. There is no separate
         * registration form anywhere on this site, which is the point:
         * blueprint section 11's free-workbook flow is "email → magic link
         * → account created → entitlement", and asking someone to choose a
         * password before they have seen the product loses most of them.
         */
        disableSignUp: false,

        /*
         * Five requests a minute. NOT per address - per CLIENT IP AND PATH.
         *
         * The comment here used to say "per address", which is wrong in a
         * way that matters. Better Auth builds the bucket key from the
         * request's IP, not from the email in the body:
         *
         *     const key = createRateLimitKey(ip ?? NO_TRUSTED_IP_KEY, path);
         *
         * So this does not stop someone spamming one mailbox from many
         * machines, and it DOES mean everybody sharing an IP shares the
         * allowance - an office, a school, a mobile carrier's NAT.
         *
         * Worse, the plugin's matcher covers both ends of the flow:
         *
         *     path.startsWith('/sign-in/magic-link') ||
         *     path.startsWith('/magic-link/verify')
         *
         * Requesting a link and then clicking it are two requests against
         * the same five. So this is really two and a half sign-ins a minute
         * for every person behind that address.
         *
         * Five is also the plugin's own default, so the shipped behaviour
         * is unchanged by any of this. `AUTH_MAGIC_LINK_MAX_PER_MINUTE`
         * exists so the end-to-end suite can raise it for the container it
         * drives, and for no other reason - see the long note on it in
         * env.schema.ts. A production deployment that raises it says so in
         * its logs on every boot.
         *
         * Two things to know before tuning them:
         *
         * 1. The limiter is OFF in development and ON in production -
         *    `enabled: options.rateLimit?.enabled ?? isProduction`. That is
         *    why the end-to-end suite passed for weeks against `pnpm dev`
         *    and then returned 429s the first time CI ran it against the
         *    real container.
         *
         * 2. If no trusted client IP can be resolved, every request on the
         *    planet shares ONE bucket per path. Behind a single proxy that
         *    sets x-forwarded-for this resolves; behind a chain of them
         *    (CloudFront in front of an ALB) the header has several values
         *    and Better Auth refuses to guess, returning null. Setting
         *    `advanced.ipAddress.trustedProxies` is therefore part of
         *    deploying this, not an optimisation - and it logs a warning
         *    saying so.
         *
         * This is Better Auth's own in-memory limiter, which means it
         * counts per container and resets on deploy. Blueprint section 17
         * calls for Upstash here so the count is shared; that lands with
         * the other rate limits.
         */
        rateLimit: {
          window: 60,
          max: env.AUTH_MAGIC_LINK_MAX_PER_MINUTE,
        },

        sendMagicLink: async ({ email, url }) => {
          await sendMagicLinkEmail({ email, url });
        },
      }),

      /*
       * Refuse passwords that appear in known breach corpora.
       *
       * Blueprint section 17: "passwords hashed (scrypt/argon2) and
       * checked against breached-password lists". This is that check, and
       * it is the single most effective password rule available — the
       * passwords used in real credential-stuffing attacks are not weak
       * in the "too short" sense, they are passwords that have already
       * leaked from somewhere else.
       *
       * How it avoids sending us anyone's password anywhere
       * ---------------------------------------------------
       * It hashes the password with SHA-1 and sends only the FIRST FIVE
       * characters of that hash to Have I Been Pwned. The service answers
       * with every leaked hash sharing that prefix — several hundred of
       * them — and the comparison happens here. So the service learns
       * that somebody, somewhere, chose a password whose hash starts with
       * those five characters, which narrows it to roughly one in a
       * million of its corpus and identifies nothing. This is called
       * k-anonymity, and it is the reason this check is acceptable at
       * all; sending the password, or the whole hash, would not be.
       *
       * It fails CLOSED: if the service cannot be reached, sign-up is
       * refused rather than waved through. That is the right default for
       * a security check and it is worth knowing, because it means an
       * outage at a third party stops new registrations. If that ever
       * becomes the wrong trade, it is a decision to make deliberately
       * and not to discover.
       */
      haveIBeenPwned({
        customPasswordCompromisedMessage:
          'That password has appeared in a known data breach. Choose a different one — it is not about how strong it looks, it is that attackers already have this exact password on a list.',
      }),

      /*
       * Must stay last.
       *
       * This plugin is what lets a Server Action set the session cookie:
       * it hooks Better Auth's response and forwards any Set-Cookie into
       * Next's own cookie store. Plugins run in order, and a plugin added
       * after it would have its cookies dropped — a sign-in that reports
       * success and leaves the visitor signed out.
       */
      nextCookies(),
    ],
  });
}

/*
 * One instance, built on first use.
 *
 * Not a top-level `export const auth = betterAuth(...)`: `next build` loads
 * every route module to compile it, with no real environment (see
 * src/lib/env.ts). A top-level call would demand a signing secret at build
 * time and fail — and giving a build real secrets is how secrets leak.
 *
 * Cached on globalThis for the same reason as the database handle: hot
 * reload would otherwise build a fresh instance, and a fresh pool, on every
 * save.
 */
const globalForAuth = globalThis as unknown as {
  iskAuth?: ReturnType<typeof createAuth>;
};

export function getAuth(): ReturnType<typeof createAuth> {
  globalForAuth.iskAuth ??= createAuth();
  return globalForAuth.iskAuth;
}

/** The instance's type, for anything that takes one as an argument. */
export type Auth = ReturnType<typeof createAuth>;
