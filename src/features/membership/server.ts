/**
 * The membership feature's server-side public surface.
 *
 * A plain re-export today, because `readMembership` is a pure function
 * over rows the caller already holds and needs no database handle. When
 * it starts reading a subscriptions table this gains the cached factory
 * the other features use, and callers do not change.
 */

export type { MembershipView } from './server/membership.service';
export { readMembership } from './server/membership.service';
