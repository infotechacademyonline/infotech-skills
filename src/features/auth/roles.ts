/**
 * roles.ts
 * What each role is allowed to be. Pure functions over a list of strings —
 * no database, no request, no session.
 * Called by: src/features/auth/server/session.ts (requireRole), the admin
 * layout in phase 5, and its own tests.
 *
 * This file exists separately from the guards that use it for one reason:
 * the question "does an editor outrank support?" has a right answer that
 * does not depend on who is signed in. Kept pure, it can be tested
 * exhaustively in microseconds — all 25 role pairs — and the guard that
 * calls it is left with nothing to get wrong but the redirect.
 *
 * Blueprint section 17: "Role-based (customer, support, editor, admin,
 * owner). A single requireRole() / requireEntitlement() helper guards every
 * server action and route."
 */
import { USER_ROLES, type UserRole } from '@/db/schema/auth';

export { USER_ROLES, type UserRole };

/**
 * Where each role sits, least privileged first.
 *
 * Read off the order of USER_ROLES rather than written out again, so the
 * database enum and the ranking cannot disagree. They are the same fact.
 *
 *   customer  0   buys workbooks, reads their own library
 *   support   1   + sees any customer's orders, resets download counts
 *   editor    2   + writes and publishes catalogue content
 *   admin     3   + refunds, user management
 *   owner     4   + the things that need one person to be accountable
 */
const RANK: Record<UserRole, number> = Object.fromEntries(
  USER_ROLES.map((role, index) => [role, index]),
) as Record<UserRole, number>;

/**
 * Is `role` a real role?
 *
 * Needed because a role arrives from the database as a string. Postgres
 * will not store anything outside the enum today, but a column can be
 * widened in a migration and a session can be read back by code that was
 * compiled against an older list. A role we do not recognise must be
 * treated as "no", never as "probably fine".
 */
export function isUserRole(role: unknown): role is UserRole {
  /*
   * Object.hasOwn, not `role in RANK`.
   *
   * `in` walks the prototype chain, and RANK is an ordinary object, so
   * `'toString' in RANK` is true — isUserRole('toString') returned true
   * until a test asked it to. roleAtLeast still said no afterwards, because
   * comparing a function to a number is NaN and NaN >= 0 is false, so
   * nothing was actually let through. But a type guard that lies is a bug
   * waiting for its second caller: getCurrentUser uses this to decide what
   * to put in `role`, and would have stored "toString" as a role.
   */
  return typeof role === 'string' && Object.hasOwn(RANK, role);
}

/**
 * Does this role meet or exceed the required one?
 *
 * The comparison is a ranking rather than a set of permissions, because the
 * five roles here genuinely nest: everything support can do, an admin can
 * do. The moment that stops being true — a "finance" role that sees refunds
 * but not customer emails — this function is the wrong shape and should
 * become a permission table. Writing that down now is cheaper than
 * discovering it when someone adds the sixth role.
 *
 * An unrecognised role is never sufficient, including for 'customer': a
 * value we cannot rank is a value we cannot reason about.
 */
export function roleAtLeast(role: unknown, required: UserRole): boolean {
  if (!isUserRole(role)) return false;
  return RANK[role] >= RANK[required];
}

/**
 * Roles that can reach the admin panel at all (blueprint section 5).
 *
 * 'support' is the floor: a customer has no business in there, and support
 * staff need it to do the job the role exists for.
 */
export const ADMIN_PANEL_MIN_ROLE: UserRole = 'support';

/** Can this role open the admin panel? */
export function canUseAdminPanel(role: unknown): boolean {
  return roleAtLeast(role, ADMIN_PANEL_MIN_ROLE);
}
