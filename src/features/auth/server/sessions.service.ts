import 'server-only';

/**
 * sessions.service.ts
 * "Where am I signed in, and how do I end one of those?"
 * Called by: the account page and the revoke Server Actions.
 *
 * Why revocation goes through Better Auth rather than a DELETE
 * ------------------------------------------------------------
 * Deleting the row would log the person out, and would also be wrong.
 * Better Auth keeps a short-lived cookie cache of the session and, when
 * secondary storage is configured, a copy outside Postgres. Removing the
 * row behind its back leaves those copies believing the session is still
 * good, which is the exact failure a "sign out everywhere" button exists
 * to prevent: the person is told the laptop is logged out, and it is not.
 *
 * So the row is found here - which is also where ownership is proved -
 * and the ending is done by the library that owns the concept.
 */

import { headers } from 'next/headers';
import { describeDevice } from '../device';
import { getAuth } from './auth';
import type { SessionsRepository } from './sessions.repository';

export type ActiveSession = {
  id: string;
  /** "Chrome on Windows", or "Unknown device". */
  device: string;
  ipAddress: string | null;
  signedInAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  /** True for the session making this very request. */
  isCurrent: boolean;
};

export function createSessionsService(repo: SessionsRepository) {
  return {
    /**
     * Every live session, with the current one marked.
     *
     * The current session is identified by looking up the request's own
     * token, rather than by guessing from "most recently updated". Two
     * tabs, or a phone used seconds ago, make recency a coin flip - and
     * mislabelling which row is "this device" turns the one safe button
     * on the page into a trap.
     */
    async listForUser(userId: string): Promise<ActiveSession[]> {
      const current = await getAuth().api.getSession({
        headers: await headers(),
        query: { disableCookieCache: true },
      });

      const currentId = current?.session.token
        ? await repo.idForToken(userId, current.session.token)
        : undefined;

      const rows = await repo.listForUser(userId);

      return rows.map((row) => ({
        id: row.id,
        device: describeDevice(row.userAgent),
        ipAddress: row.ipAddress,
        signedInAt: row.createdAt,
        lastSeenAt: row.updatedAt,
        expiresAt: row.expiresAt,
        isCurrent: row.id === currentId,
      }));
    },

    /**
     * End one session belonging to this user.
     *
     * Returns false when the id matches nothing of theirs. It does NOT
     * throw and does not say whether the id exists at all, because the
     * only way to ask this question with somebody else's id is to be
     * probing, and a different answer for "not yours" than for "no such
     * thing" is what makes probing worthwhile.
     */
    async revoke(userId: string, sessionId: string): Promise<boolean> {
      const token = await repo.tokenForOwnedSession(userId, sessionId);
      if (!token) return false;

      await getAuth().api.revokeSession({
        body: { token },
        headers: await headers(),
      });

      return true;
    },

    /** End every session except the one making this request. */
    async revokeOthers(): Promise<void> {
      await getAuth().api.revokeOtherSessions({
        headers: await headers(),
      });
    },
  };
}

export type SessionsService = ReturnType<typeof createSessionsService>;
