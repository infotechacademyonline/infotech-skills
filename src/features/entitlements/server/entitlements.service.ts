/**
 * entitlements.service.ts
 * The rules about access. No SQL, no HTTP, no redirects.
 * Called by: the guard, the library page, and later the Stripe webhook.
 *
 * Everything here is a plain function of its inputs and its repository, so
 * the ranking logic can be tested without a browser and the SQL can be
 * tested without a paywall.
 */
import 'server-only';
import type { EntitlementAccess } from '../access';
import { accessAtLeast } from '../access';
import type {
  createEntitlementsRepository,
  EntitlementRow,
} from './entitlements.repository';

type Repo = ReturnType<typeof createEntitlementsRepository>;

export function createEntitlementsService(repo: Repo) {
  return {
    /**
     * May this user do `required` to this product?
     *
     * The whole question the store exists to answer, and the reason it is
     * not a single SQL predicate: a user may hold several levels at once,
     * and `download` satisfies a `read_online` requirement while the
     * reverse is false. So the database returns what is held, and the
     * ranking in access.ts decides whether it is enough.
     *
     * `.some` rather than a sort-and-take-highest: the question is "is any
     * held level sufficient", and that is cheaper to read and impossible to
     * get wrong when a third level appears.
     */
    async hasAccess(
      userId: string,
      productId: string,
      required: EntitlementAccess,
    ): Promise<boolean> {
      const held = await repo.accessLevelsFor(userId, productId);

      return held.some((level) => accessAtLeast(level, required));
    },

    /** Everything this user may currently read or download. */
    async listForUser(userId: string): Promise<EntitlementRow[]> {
      return repo.listForUser(userId);
    },

    /**
     * Give access, or extend it.
     *
     * A thin pass-through today. It exists anyway, rather than letting
     * callers reach for the repository, because the Stripe webhook in phase
     * 3 is the thing that will call it - and when that arrives the rules
     * about WHICH level a purchase grants, and how long a membership period
     * runs, belong here rather than in a route handler.
     */
    async grant(input: {
      userId: string;
      productId: string;
      access: EntitlementAccess;
      source: 'purchase' | 'membership' | 'manual';
      /* The order that paid for it. The database requires one when the
       * source is `purchase`; see `entitlements_purchase_has_order`. */
      orderId?: string | null;
      endsAt?: Date | null;
    }): Promise<{ id: string }> {
      return repo.grant(input);
    },

    /** Take access back. Returns the number of grants revoked. */
    async revoke(
      userId: string,
      productId: string,
      access?: EntitlementAccess,
    ): Promise<number> {
      return repo.revoke(userId, productId, access);
    },
  };
}
