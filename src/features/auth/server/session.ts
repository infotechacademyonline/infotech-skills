/**
 * session.ts
 * "Who is asking, and are they allowed?" — the only place the rest of the
 * server is meant to answer that.
 * Called by: every protected page, Server Action and route handler.
 *
 * Blueprint section 17 asks for "a single requireRole() /
 * requireEntitlement() helper [that] guards every server action and route".
 * The reason it must be single is worth stating: an access check copied
 * into twelve files is twelve chances to write `!==` where you meant `===`,
 * and the one that is wrong is the one nobody reads again. Here there is
 * one implementation, it is tested, and a new protected page is one line.
 *
 * requireEntitlement() is not here yet. Entitlements are a table that does
 * not exist until phase 3, and a guard that always says yes is worse than
 * no guard at all — it reads as protection in every file that calls it.
 */
import 'server-only';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { UserRole } from '@/features/auth/roles';
import { isUserRole, roleAtLeast } from '@/features/auth/roles';
import { isSafeReturnPath, signInPath } from '@/features/auth/urls';
import { getAuth } from './auth';

/*
 * Re-exported so a protected page has one import to remember. The
 * implementations are in urls.ts because they are pure strings and must be
 * testable without a database — see the comment at the top of that file.
 */
export { isSafeReturnPath, signInPath };

/** The signed-in user, as the rest of the server sees them. */
export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
}

/**
 * The current user, or null.
 *
 * `headers()` is awaited because in the App Router it is a request-scoped
 * value, not a global — there is no ambient "current request" to read, and
 * that is deliberate: it is what lets one server render many requests
 * concurrently without them seeing each other's cookies.
 *
 * Calling this makes the page that calls it dynamic, which is correct for
 * anything that depends on who is looking, and the reason the site header
 * does NOT call it (see components/account-menu.tsx).
 *
 * ── Why this always asks the database ──────────────────────────────────
 *
 * `disableCookieCache: true` on every call, and the story behind that one
 * line is worth the space.
 *
 * Better Auth keeps a signed five-minute copy of the session in a second
 * cookie, so reading a session usually costs no query. That copy cannot be
 * forged — it is signed with our secret — but it also cannot be REVOKED.
 * Deleting the session row does not reach into somebody's browser and
 * remove their cached copy, so for up to five minutes a revoked session
 * still reads as valid.
 *
 * That is not a theory. An end-to-end test signed two browsers into one
 * account and reset the password in the first; the second was still served
 * the account page. A password reset is most often done BECAUSE somebody
 * else has the password, so five minutes of continued access for exactly
 * that person is the one case where the optimisation is unacceptable.
 *
 * The first fix was cleverer and wrong: ask the database only in the
 * guards, and let cheap cosmetic reads keep using the cache. It produced
 * an immediate redirect loop. /account read the database, found no session
 * and redirected to /sign-in; /sign-in read the cache, saw a session and
 * redirected to /account; the browser gave up with ERR_TOO_MANY_REDIRECTS.
 * Two pages that disagree about whether you are signed in cannot both be
 * right, and a "cosmetic" read that drives a redirect is not cosmetic.
 *
 * So there is one answer on the server, and it is the authoritative one.
 * The cookie cache is not wasted: the site header asks through the client
 * (`authClient.useSession()`), which runs on every page and is allowed to
 * be a few minutes stale, because being wrong there shows the wrong menu
 * rather than opening the wrong page.
 *
 * Better Auth's own source draws the same line, in as many words: "Pass
 * the result as `disableCookieCache` so a revoked-but-cached session
 * cannot authorize a sensitive action."
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await getAuth().api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });

  if (!session) return null;

  const { user } = session;

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
    image: user.image ?? null,

    /*
     * The role comes back as a string from the database. It is narrowed
     * through the same check the guards use, and anything unrecognised
     * becomes 'customer' — the least privilege, never the most. A value we
     * cannot rank must not be treated as "probably fine".
     */
    role: isUserRole(user.role) ? user.role : 'customer',
  };
}

/**
 * The current user, or a redirect to sign in.
 *
 * Returns `CurrentUser`, not `CurrentUser | null`, which is the point: the
 * caller gets a value it does not have to check. `redirect()` throws a
 * special error that Next catches and turns into a response, so execution
 * genuinely stops here — the `return` after it is unreachable and TypeScript
 * knows, because redirect's return type is `never`.
 *
 * The current path is passed along so that signing in puts someone back
 * where they were trying to go, rather than on a generic account page.
 */
export async function requireUser(returnTo?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (user) return user;

  redirect(signInPath(returnTo));
}

/**
 * The current user, if they hold at least `role`.
 *
 * Note what the two failures do differently. Someone not signed in is sent
 * to sign in — they may well be allowed, they just have not proved it.
 * Someone signed in without the role gets a 404, not a 403: telling a
 * customer that /admin/refunds exists and they may not have it is a map of
 * the admin panel, drawn for anybody who guesses a URL.
 */
export async function requireRole(role: UserRole): Promise<CurrentUser> {
  const user = await requireUser();

  if (!roleAtLeast(user.role, role)) notFound();

  return user;
}
