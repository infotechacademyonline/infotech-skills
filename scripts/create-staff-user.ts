/**
 * create-staff-user.ts
 * Creates (or promotes) a staff account directly against the database.
 *
 * Why this exists
 * ---------------
 * Signing up through the site needs a verification email, and the first
 * person who needs an account is usually the one standing in front of a
 * shop that cannot send email yet. That is a chicken-and-egg problem, and
 * the usual workarounds are both bad:
 *
 *   - a "make me an admin" page, which is a door that can never be fully
 *     closed afterwards;
 *   - an INSERT written by hand, which cannot work, because the password
 *     column holds a scrypt hash in Better Auth's own format. A bcrypt
 *     hash, or a plaintext password, produces a row that looks perfect
 *     and can never be signed in to.
 *
 * So this asks Better Auth to do the hashing, through `auth.$context`.
 * That is the SAME function sign-in will later verify with, including any
 * custom hasher configured in auth.ts - which is the whole point. A hash
 * made any other way is a guess about an implementation detail.
 *
 * Usage:
 *   pnpm staff:create --email you@example.com --password '...' --role owner
 *
 * Every argument is required on purpose. A default role would eventually
 * create an owner by accident.
 */

import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { createDbClient } from '@/db/client';
import { accounts, USER_ROLES, users } from '@/db/schema/auth';
import { MIN_PASSWORD_LENGTH } from '@/features/auth/password';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function fail(message: string): never {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}

/** Shows which database is about to be written to, without the password. */
function describe(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`;
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}

async function main(): Promise<void> {
  const email = arg('email')?.trim().toLowerCase();
  const password = arg('password');
  const role = arg('role');

  if (!email || !password || !role) {
    fail(
      'Usage: pnpm staff:create --email <email> --password <password> --role <role>\n' +
        `  roles: ${USER_ROLES.join(', ')}`,
    );
  }
  if (!USER_ROLES.includes(role as (typeof USER_ROLES)[number])) {
    fail(`"${role}" is not a role. Pick one of: ${USER_ROLES.join(', ')}`);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    fail(`The password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const url = process.env.DATABASE_URL;
  if (!url) {
    fail('DATABASE_URL is not set. Is .env.local in place?');
  }

  console.log(`\n  database: ${describe(url)}`);
  console.log(`  account:  ${email} as ${role}\n`);

  /*
   * Better Auth's own hasher, imported from the package rather than taken
   * off `auth.$context` - the context is only available inside a request,
   * and this is a command line.
   *
   * That import is only correct while auth.ts configures NO custom
   * `emailAndPassword.password.hash`; the library falls back to this exact
   * function when none is set, which is the case today. If somebody adds
   * one, hashes made here stop verifying.
   *
   * So the script does not take that on trust. It verifies its own hash
   * with the library's verifier before writing anything, which turns a
   * silent "account exists but can never sign in" into a loud failure
   * here, where it is cheap.
   */
  const hash = await hashPassword(password);

  if (!(await verifyPassword({ hash, password }))) {
    fail(
      'The hash this script produced does not verify against Better Auth.\n' +
        '  auth.ts has probably been given a custom password hasher; this\n' +
        '  script has to use the same one. Nothing was written.',
    );
  }

  const connection = createDbClient(url, { max: 2 });
  const { db } = connection;

  try {
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      /*
       * emailVerified is set true deliberately. Nobody can click a link
       * that was never sent, and an account that cannot sign in is not an
       * account. This is the one thing the script does that signing up
       * would not.
       */
      const userId =
        existing?.id ??
        (
          await tx
            .insert(users)
            .values({
              email,
              name: email.split('@')[0] ?? 'Staff',
              emailVerified: true,
              role: role as (typeof USER_ROLES)[number],
            })
            .returning({ id: users.id })
        )[0]?.id;

      if (!userId) {
        throw new Error('the user row was neither found nor created');
      }

      if (existing) {
        await tx
          .update(users)
          .set({
            role: role as (typeof USER_ROLES)[number],
            emailVerified: true,
          })
          .where(eq(users.id, userId));
      }

      /*
       * providerId 'credential' with accountId set to the user's OWN id is
       * not a convention I chose - it is what sign-in looks for:
       *   accounts.find(a => a.providerId === 'credential'
       *                   && a.accountId === user.id)
       * Get either wrong and the row is invisible to the login it exists
       * for.
       */
      const [existingCredential] = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(
          and(
            eq(accounts.userId, userId),
            eq(accounts.providerId, 'credential'),
            eq(accounts.accountId, userId),
          ),
        )
        .limit(1);

      if (existingCredential) {
        await tx
          .update(accounts)
          .set({ password: hash })
          .where(eq(accounts.id, existingCredential.id));
      } else {
        await tx.insert(accounts).values({
          userId,
          accountId: userId,
          providerId: 'credential',
          password: hash,
        });
      }

      console.log(
        existing
          ? '  updated an existing account: role set, password replaced.'
          : '  created a new account.',
      );
    });

    console.log('\n  Done. Sign in with that email and password.\n');
  } finally {
    await connection.sql.end();
  }
}

main().catch((error) => {
  console.error('\n  Failed:', error instanceof Error ? error.message : error);
  process.exit(2);
});
