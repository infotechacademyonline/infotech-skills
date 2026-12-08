/**
 * guard.ts
 * requireEntitlement() - the paywall, as one function.
 * Called by: the web reader and the download route (phase 4), and any page
 * that may only be seen by someone who paid.
 *
 * It sits here rather than in the service because it does something the
 * service deliberately will not: it ends the request. The service answers
 * questions; this decides what happens to someone who gets the wrong answer.
 * Same division as features/auth/server/session.ts, where getCurrentUser
 * reports and requireUser redirects.
 */
import 'server-only';
import { notFound } from 'next/navigation';
import type { CurrentUser } from '@/features/auth/server/session';
import { requireUser } from '@/features/auth/server/session';
import type { EntitlementAccess } from '../access';
import { entitlements } from '../server';

/**
 * The current user, if they may do `access` to this product.
 *
 * Takes a product ID, not a slug, and that is a choice worth explaining.
 * Resolving a slug would make this import the catalog feature, so the
 * paywall would depend on the shop - and every caller already has the
 * product in hand, because a reader page needs its title and its file
 * before it can render anything. So the lookup is not extra work, and
 * keeping it outside means this function has exactly one job.
 *
 * The two failures are treated differently, on purpose:
 *
 *   not signed in    -> redirect to sign in, carrying where they were going.
 *                       They may well be entitled; they just have not proved
 *                       who they are yet. Sending them to a dead end here
 *                       would strand somebody who had simply been logged out
 *                       by a session expiring.
 *
 *   no entitlement   -> notFound(). Conservative, and the same reasoning as
 *                       requireRole: the least informative answer is the
 *                       safest default, and it cannot be mined by guessing
 *                       URLs. The precise message belongs to a page that can
 *                       say something useful - "your membership ended on the
 *                       3rd, renew to keep reading" - and no such page exists
 *                       yet. When it does, THIS is the line to change, and it
 *                       should be changed, because a 404 shown to a paying
 *                       customer whose card expired is a support ticket.
 *
 * Note what it does NOT do: check `emailVerified`. Proving you own an inbox
 * and having paid are separate facts, and conflating them would lock out
 * somebody who bought a workbook through a magic link - which confirms the
 * address anyway - or a Google account, where Google did the confirming.
 */
export async function requireEntitlement(
  productId: string,
  access: EntitlementAccess,
  returnTo?: string,
): Promise<CurrentUser> {
  const user = await requireUser(returnTo);

  const allowed = await entitlements().hasAccess(user.id, productId, access);

  if (!allowed) notFound();

  return user;
}
