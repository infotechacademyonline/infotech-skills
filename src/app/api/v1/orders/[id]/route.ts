/**
 * GET /api/v1/orders/:id - one of the signed-in person's orders, with
 * its line items.
 *
 * The interesting decision is what to answer for an order that exists
 * but belongs to somebody else: 404, not 403. See `notFound` in
 * responses.ts for the reasoning - a 403 confirms the id is real, so
 * anybody holding a list of ids can sort it into real and fake by
 * reading status codes. The owner check lives in the WHERE clause, so
 * "not yours" and "no such order" are genuinely the same outcome here
 * rather than two branches that must agree.
 */

import { isUuid } from '@/features/api/server/params';
import {
  notFound,
  ok,
  serverError,
  unauthenticated,
} from '@/features/api/server/responses';
import { orderJson } from '@/features/api/server/serialisers';
import { getCurrentUser } from '@/features/auth/server/session';
import { orders } from '@/features/orders/server';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const user = await getCurrentUser();

  if (!user) {
    return unauthenticated();
  }

  /*
   * Checked before the query, not after it. `orders.id` is a uuid
   * column, so a junk id reaches Postgres as a malformed literal and the
   * driver throws - which the catch below would turn into a 500 for what
   * is really just a wrong URL. An id that cannot exist is not found.
   */
  if (!isUuid(id)) {
    return notFound('order');
  }

  try {
    /*
     * `getOwned`, not `findById`. The repository offers both, and the
     * names say who each is for - the same discipline that keeps the
     * webhook's unscoped `getBySession` from being reached for by
     * accident. An optional `userId` argument on one function would make
     * this a one-character mistake.
     */
    const order = await orders().getOwned(id, user.id);

    if (!order) {
      return notFound('order');
    }

    return ok(orderJson(order), { stance: 'private' });
  } catch (error) {
    console.error('[api/v1/orders/:id]', error);
    return serverError();
  }
}
