/**
 * GET /api/v1/library - what the signed-in person may actually read.
 *
 * Named for what it means to a customer rather than for the table behind
 * it. "Entitlements" is our word; "library" is theirs, and it is already
 * the word on /account/library. A URL is part of the contract, so it
 * should age with the product rather than with the schema.
 *
 * What this does NOT return is the point: no storage keys, no checksums,
 * no download URLs. It says what you may read, not how to fetch it.
 * Issuing a download is a separate, short-lived, single-use concern -
 * phase 4 - and mixing the two would turn a cacheable "what do I own"
 * list into a bearer of capabilities.
 */

import {
  ok,
  serverError,
  unauthenticated,
} from '@/features/api/server/responses';
import { entitlementJson } from '@/features/api/server/serialisers';
import { getCurrentUser } from '@/features/auth/server/session';
import { entitlements } from '@/features/entitlements/server';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const user = await getCurrentUser();

  if (!user) {
    return unauthenticated();
  }

  try {
    /*
     * `listForUser` returns only LIVE grants - the same definition of
     * live that `entitlements_one_live_idx` enforces, expressed once in
     * the repository rather than re-derived here. An expired membership
     * therefore drops out of this list on its own, with nothing in this
     * file knowing the rule.
     */
    const rows = await entitlements().listForUser(user.id);

    return ok(rows.map(entitlementJson), { stance: 'private' });
  } catch (error) {
    console.error('[api/v1/library]', error);
    return serverError();
  }
}
