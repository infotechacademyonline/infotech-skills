/**
 * access.ts
 * The two access levels, and how to compare them.
 * Called by: the entitlements service, the guard, and any component deciding
 * whether to show "Download" or "Buy".
 *
 * Pure, and deliberately free of any import from the server or the database,
 * so a Client Component can use it without dragging Drizzle into the browser
 * bundle. Same split, and same reason, as features/auth/roles.ts.
 */

/**
 * download outranks read_online.
 *
 * This is the difference between owning and renting, written as a number.
 * Buying a workbook gives you a file to keep; a membership lets you read it
 * while you are paying. So anyone who may download may obviously also read
 * online, and the reverse is not true - which is exactly what a lapsed
 * member losing the workbook, and a buyer never losing it, comes down to.
 *
 * A ranking rather than a permission set because these two genuinely nest.
 * The moment a third level arrives that does NOT nest - "print", say, which
 * a member might have and a buyer of a digital-only edition might not - this
 * function is the wrong shape and should become a capability table. Writing
 * that down now is cheaper than discovering it with the third level.
 */
const RANK = {
  read_online: 0,
  download: 1,
} as const;

/** The access levels, for iterating and for Zod. */
export const ENTITLEMENT_ACCESS = ['read_online', 'download'] as const;

export type EntitlementAccess = (typeof ENTITLEMENT_ACCESS)[number];

/**
 * Is this an access level we recognise?
 *
 * Needed because the value arrives from the database as a string. Postgres
 * will not store anything outside the enum today, but enums get widened in
 * migrations, and code compiled against an older list still has to read
 * those rows. A level we do not recognise must be treated as "no", never as
 * "probably fine" - this guard sits in front of a paywall.
 *
 * Object.hasOwn rather than `in`, because `in` walks the prototype chain and
 * RANK is an ordinary object: `'toString' in RANK` is true. See the same
 * note, learned the same way, in features/auth/roles.ts.
 */
export function isEntitlementAccess(
  value: unknown,
): value is EntitlementAccess {
  return typeof value === 'string' && Object.hasOwn(RANK, value);
}

/**
 * Does the access level somebody HOLDS satisfy what is REQUIRED?
 *
 * The argument order matters and is easy to get backwards, so it is worth
 * saying out loud: `accessAtLeast(held, required)`. Reversed, a member would
 * be handed downloads.
 *
 * An unrecognised held level is never sufficient. An unrecognised REQUIRED
 * level is also never satisfied - if a caller asks for a level this build
 * does not know about, the safe answer is no, not "well, nothing matched, so
 * yes".
 */
export function accessAtLeast(held: unknown, required: unknown): boolean {
  if (!isEntitlementAccess(held)) return false;
  if (!isEntitlementAccess(required)) return false;

  return RANK[held] >= RANK[required];
}
