import 'server-only';

/**
 * sessions.repository.ts
 * Reading and ending a person's own sessions.
 * Called by: sessions.service.ts only.
 *
 * `server-only` at the top is not decoration. Every row in this table
 * contains a `token`, and that token IS the credential - holding it is
 * being signed in. If this file were ever pulled into a client bundle by
 * an innocent-looking import, the build would now fail instead of
 * shipping session tokens to the browser.
 *
 * Note what this file does NOT export: a token, ever. `listForUser`
 * selects columns explicitly rather than using `select()`, so adding a
 * column to the schema later cannot silently widen what the account page
 * receives. `tokenForOwnedSession` is the single place a token leaves,
 * and it only answers for a session the caller has proved it owns.
 */

import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { sessions } from '@/db/schema';

export type SessionRow = {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
};

export function createSessionsRepository(db: Db) {
  /*
   * "Live" means not yet expired, measured by the DATABASE's clock, for
   * the same reason the entitlements guard does: the app server and the
   * database are two machines, and a list that disagrees with the thing
   * enforcing access is worse than no list.
   *
   * Expired rows are left in the table for Better Auth to clean up; they
   * are simply never shown, because a session that can no longer sign
   * anybody in is not something a person can act on.
   */
  const isLive = () => gt(sessions.expiresAt, sql`now()`);

  return {
    /** Every live session for this account, newest first. No tokens. */
    async listForUser(userId: string): Promise<SessionRow[]> {
      return db
        .select({
          id: sessions.id,
          ipAddress: sessions.ipAddress,
          userAgent: sessions.userAgent,
          createdAt: sessions.createdAt,
          updatedAt: sessions.updatedAt,
          expiresAt: sessions.expiresAt,
        })
        .from(sessions)
        .where(and(eq(sessions.userId, userId), isLive()))
        .orderBy(desc(sessions.updatedAt));
    },

    /**
     * The token for one session, but ONLY if it belongs to this user.
     *
     * The userId is part of the WHERE clause rather than checked
     * afterwards. That is the difference between "find it, then see whose
     * it is" and "find the one that is theirs": the first has a window in
     * which a mistake leaks another person's session, the second cannot
     * return a row that is not theirs at all.
     */
    async tokenForOwnedSession(
      userId: string,
      sessionId: string,
    ): Promise<string | undefined> {
      const [row] = await db
        .select({ token: sessions.token })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .limit(1);

      return row?.token;
    },

    /** The id of the session a given token belongs to, for marking "this device". */
    async idForToken(
      userId: string,
      token: string,
    ): Promise<string | undefined> {
      const [row] = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.token, token), eq(sessions.userId, userId)))
        .limit(1);

      return row?.id;
    },
  };
}

export type SessionsRepository = ReturnType<typeof createSessionsRepository>;
