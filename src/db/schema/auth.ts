/**
 * auth.ts
 * Who people are, and the proof that they are still signed in: users,
 * sessions, accounts and verification tokens.
 * Called by: src/db/schema/index.ts, and the Better Auth adapter in
 * src/features/auth/server/auth.ts.
 *
 * Blueprint sections 10 and 17. Four tables, and only four, because Better
 * Auth owns this part of the database: it reads and writes these rows
 * itself through the Drizzle adapter. That has one consequence worth
 * stating plainly before anything else in this file:
 *
 *   The column names here are not ours to choose.
 *
 * Better Auth asks the adapter for `user.emailVerified`, and the adapter
 * looks up the property of that exact name on the exported table object. A
 * table that calls it `verifiedAt` compiles, migrates, and then fails at
 * runtime on the first sign-in. The property names below were taken from
 * the library's own table definitions, not from memory, and the library
 * re-checks them at startup (`database.validateSchema`), which is why a
 * mistake here surfaces as a clear error rather than a missing session.
 *
 * The *column* names are ours: `email_verified` in Postgres, `emailVerified`
 * in TypeScript, matching every other table in this schema.
 *
 * Why not let Better Auth's CLI generate this file
 * -----------------------------------------------
 * It would emit text primary keys, `timestamp` without a timezone, and no
 * triggers — four tables that look nothing like the six we already have.
 * Writing them by hand keeps one set of conventions across the whole
 * database, at the cost of the care taken above.
 */
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { fkId, primaryId, timestamps } from './_columns';

/**
 * The five roles from blueprint section 17.
 *
 * Exported as a plain array as well as a Postgres enum because three
 * different layers need the same list: the database (to reject anything
 * else), Better Auth (to validate the field), and `requireRole()` (to rank
 * them). Three hand-written copies would drift.
 *
 * Order matters and is not alphabetical: it runs from least to most
 * privileged, and `src/features/auth/roles.ts` reads the ranking straight
 * off the index. Inserting a role in the middle therefore changes who can
 * do what — deliberately, since that is the only honest way to add one.
 */
export const USER_ROLES = [
  'customer',
  'support',
  'editor',
  'admin',
  'owner',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const userRole = pgEnum('user_role', USER_ROLES);

/** What the Appearance control on the profile screen sets. */
export const APPEARANCE_PREFERENCES = ['light', 'dark', 'auto'] as const;
export type AppearancePreference = (typeof APPEARANCE_PREFERENCES)[number];
export const appearancePreference = pgEnum(
  'appearance_preference',
  APPEARANCE_PREFERENCES,
);

/**
 * A person with an account.
 *
 * `name` is NOT NULL with no default even though a magic-link sign-up never
 * asks for one — Better Auth writes an empty string in that case. That is
 * the library's behaviour, not a gap: an empty string is a name nobody has
 * given us yet, while NULL would mean the same thing in a second, separate
 * way, and every piece of code that renders a name would have to handle
 * both.
 *
 * There is no `deleted_at` here, unlike `products`. Soft delete only works
 * if every query filters on it, and the queries against this table are
 * inside Better Auth where we cannot add a `where`. A row marked deleted
 * would still sign in, which is worse than no column at all. Real account
 * deletion is phase 5 and will be a deliberate cascade.
 */
export const users = pgTable(
  'users',
  {
    id: primaryId(),

    /*
     * Unique, and that uniqueness is load-bearing: it is what makes "sign
     * in with your email" mean one person. Postgres compares text
     * case-sensitively, so Ada@example.com and ada@example.com would be two
     * accounts — Better Auth normalises to lower case before writing, and
     * the index below is on the stored value.
     */
    email: text('email').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    name: text('name').notNull(),

    /** Avatar URL, from Google sign-in later. Nobody uploads one yet. */
    image: text('image'),

    /*
     * Defaulted in the database as well as in Better Auth's field config.
     * The two defaults are not redundant: the library's one applies to rows
     * it inserts, this one to rows inserted by a seed, a migration or a
     * person at a psql prompt. A NULL role would be a user no role check
     * can reason about.
     */
    role: userRole('role').notNull().default('customer'),

    /*
     * Given and family name, beside `name` rather than instead of it.
     *
     * Better Auth owns `name` - it writes it on sign-up and on a Google
     * sign-in - so removing it would mean fighting the library on every
     * write. These two are what the profile screen edits, and the save
     * action writes `name` from them in the same statement so the two
     * never drift apart.
     *
     * Nullable because a split is a guess. "Omowale Biobaku" divides
     * cleanly; plenty of names do not, and a row where we could not tell
     * should say so rather than assert a wrong surname.
     */
    firstName: text('first_name'),
    lastName: text('last_name'),

    /**
     * IANA zone, e.g. 'Europe/London'. Used for the times shown in the
     * admin and the audit log.
     *
     * Null means "ask the browser", which is right for everyone who has
     * never opened this screen. A stored default of UTC would look like
     * a decision somebody made and would quietly mis-stamp every time on
     * screen for staff in Lagos.
     */
    timeZone: text('time_zone'),

    /**
     * Which emails this person wants. Staff only in practice; a customer
     * row simply never has them switched on.
     *
     * Five columns rather than one JSON blob: each is a question with a
     * yes or no answer, they are queried together when a notification
     * goes out, and a typo in a JSON key is a silent "no" where a typo
     * in a column name does not compile.
     */
    notifyOrderPaid: boolean('notify_order_paid').notNull().default(true),
    notifyPaymentFailed: boolean('notify_payment_failed')
      .notNull()
      .default(true),
    notifyReviewPending: boolean('notify_review_pending')
      .notNull()
      .default(true),
    notifyRefundRequested: boolean('notify_refund_requested')
      .notNull()
      .default(true),
    /** Off by default, as the design shows it. */
    notifyWeeklySummary: boolean('notify_weekly_summary')
      .notNull()
      .default(false),

    /**
     * Light, dark, or follow the device.
     *
     * 'auto' is the default because it is the only one that is not a
     * guess about somebody's eyes or their room.
     */
    appearance: appearancePreference('appearance').notNull().default('auto'),

    ...timestamps,
  },
  (t) => [uniqueIndex('users_email_key').on(t.email)],
);

/**
 * One signed-in browser.
 *
 * Sessions live in the database rather than only in a signed cookie, which
 * is the whole point of blueprint section 17's "sessions stored in DB and
 * revocable". A stateless JWT cannot be withdrawn: once issued it is valid
 * until it expires, so "sign out everywhere" and "lock this account now"
 * are both impossible. A row can simply be deleted.
 *
 * The cost is a database read per request, which is why Better Auth caches
 * the session in a short-lived signed cookie as well.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: primaryId(),

    /*
     * The secret the browser holds, in the cookie. Unique so that a
     * duplicate is a write failure rather than two users sharing a session,
     * and never logged anywhere: this value IS the credential.
     */
    token: text('token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),

    /*
     * Recorded so the account page can show "Chrome on Windows, Lagos, 2
     * hours ago" and let someone end a session they do not recognise.
     * Nullable because a request can arrive without them.
     */
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),

    userId: fkId('user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),

    ...timestamps,
  },
  (t) => [
    uniqueIndex('sessions_token_key').on(t.token),
    /*
     * Every authenticated request looks a session up by token, which the
     * unique index above already serves. This one serves the other
     * direction — "all sessions for this user" — needed to list them and to
     * revoke them all at once.
     */
    index('sessions_user_id_idx').on(t.userId),
  ],
);

/**
 * How a user proves who they are: one row per method.
 *
 * The name is Better Auth's and reads oddly at first — an "account" here is
 * not the user's account on the site, it is a *credential*. A person who
 * signs in with Google and later sets a password has one `users` row and two
 * `accounts` rows.
 *
 * `password` holds a scrypt hash, never a password. It is NULL for every row
 * today, because magic links are the only way in so far.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: primaryId(),

    /** 'credential' for a password, or the provider's own user id. */
    accountId: text('account_id').notNull(),
    /** 'credential', 'google', 'github'. */
    providerId: text('provider_id').notNull(),

    userId: fkId('user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),

    /*
     * OAuth tokens, for providers whose APIs we call on the user's behalf.
     * We do not call any yet; Google sign-in only needs the identity.
     * They are here because Better Auth writes them when present, and a
     * column it expects and cannot find is a runtime error.
     */
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', {
      withTimezone: true,
    }),
    scope: text('scope'),

    /** A scrypt hash. NULL until someone sets a password. */
    password: text('password'),

    ...timestamps,
  },
  (t) => [
    /*
     * One row per provider per user: a second Google credential for the
     * same person is a bug, and without this constraint a race between two
     * simultaneous sign-ins could create one.
     */
    uniqueIndex('accounts_provider_account_key').on(t.providerId, t.accountId),
    index('accounts_user_id_idx').on(t.userId),
  ],
);

/**
 * Short-lived, single-use tokens. Magic links live here.
 *
 * `identifier` says what the token is for and who it belongs to, and
 * `value` is the token itself — hashed, because of `storeToken: 'hashed'`
 * in the auth config. That choice is why a leak of this table is not a leak
 * of working sign-in links: the hash cannot be put back in a URL.
 *
 * Rows are deleted as they are used, so the table is near-empty in normal
 * operation. It is the one table here with no user_id: a magic link is
 * requested before we know whether an account exists.
 */
export const verifications = pgTable(
  'verifications',
  {
    id: primaryId(),

    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),

    ...timestamps,
  },
  (t) => [
    /*
     * Not unique. The same person can ask for a second magic link before
     * the first expires — pressing the button twice is normal — and each
     * request is its own row with its own token. Verification deletes the
     * row it matched, so an old link stops working once a newer one is used.
     */
    index('verifications_identifier_idx').on(t.identifier),
    /*
     * Expired rows are swept by a periodic delete (`WHERE expires_at <
     * now()`), which needs this index or it degrades into a full scan of a
     * table that only ever grows.
     */
    index('verifications_expires_at_idx').on(t.expiresAt),
  ],
);
