/**
 * GET /api/v1/orders - the signed-in person's own orders, newest first.
 *
 * The first endpoint here that is not public, and everything about it
 * follows from that: it reads the session before it reads the database,
 * it is scoped to one user in the SQL rather than filtered afterwards,
 * and it is never cached.
 */

import {
  ok,
  serverError,
  unauthenticated,
} from '@/features/api/server/responses';
import { orderSummaryJson } from '@/features/api/server/serialisers';
import { getCurrentUser } from '@/features/auth/server/session';
import { orders } from '@/features/orders/server';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  /*
   * `getCurrentUser` rather than `requireUser`. They differ in what they
   * do when nobody is signed in: requireUser REDIRECTS, which is right
   * for a page and useless here - an HTTP client asked for JSON and a 302
   * to /sign-in is not an answer it can use. So this returns 401 and lets
   * the caller decide.
   *
   * It reads the session with `disableCookieCache: true`, so a session
   * revoked seconds ago is already invalid here. That matters more for an
   * API than for a page: a stolen token is likelier to be replayed by a
   * script than by a browser.
   */
  const user = await getCurrentUser();

  if (!user) {
    return unauthenticated();
  }

  try {
    /*
     * Scoped by `user.id` inside the query, not filtered after it. The
     * difference is that a filter can be forgotten in a later refactor
     * and the SQL cannot - `listForUser` has no way to return somebody
     * else's rows.
     */
    const rows = await orders().listForUser(user.id);

    return ok(rows.map(orderSummaryJson), { stance: 'private' });
  } catch (error) {
    console.error('[api/v1/orders]', error);
    return serverError();
  }
}
