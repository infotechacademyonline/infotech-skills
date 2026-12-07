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
import { sendMagicLinkEmail } from './magic-link-email';

/** Fifteen minutes, in seconds. Blueprint section 17. */
const MAGIC_LINK_TTL_SECONDS = 60 * 15;

/** Thirty days, in seconds. */
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

/** One day, in seconds. */
const SESSION_REFRESH_SECONDS = 60 * 60 * 24;

/** Five minutes, in seconds. */
const SESSION_COOKIE_CACHE_SECONDS = 60 * 5;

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

    /*
     * Email and password sign-in is deliberately off.
     *
     * Blueprint section 11 lists it as a v1 option alongside magic links
     * and Google, and section 17 requires that passwords be hashed AND
     * checked against breached-password lists. Turning the flag on without
     * that check would ship the weakest of the three ways in. It arrives
     * with the haveibeenpwned plugin, in its own step.
     */
    emailAndPassword: { enabled: false },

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
         * Five requests a minute per address. Enough for a person pressing
         * the button again because the first email was slow; not enough to
         * use this endpoint to send mail to someone else repeatedly.
         *
         * This is Better Auth's own in-memory limiter, which means it
         * counts per container and resets on deploy. Blueprint section 17
         * calls for Upstash here so the count is shared; that lands with
         * the other rate limits.
         */
        rateLimit: { window: 60, max: 5 },

        sendMagicLink: async ({ email, url }) => {
          await sendMagicLinkEmail({ email, url });
        },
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
