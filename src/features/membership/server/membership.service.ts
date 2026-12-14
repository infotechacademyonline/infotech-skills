/**
 * membership.service.ts
 * What this person's membership currently gives them.
 *
 * Why this is not just a filter in the page
 * -----------------------------------------
 * The dashboard could read the entitlements table and count the rows whose
 * source is 'membership'. That is what this does TODAY, and it is still
 * worth a module of its own, because the two questions come apart as soon
 * as real subscriptions exist:
 *
 *   an entitlement answers "what may they open?"
 *   a membership answers "are they still paying, and until when?"
 *
 * Those agree right up to the moment somebody cancels. A cancelled
 * subscription that is paid up to the end of the month is NOT active - the
 * renewal is gone - while every entitlement it granted is still perfectly
 * valid until that date. A past_due subscription is the mirror image: the
 * payment has failed, the entitlements have not been revoked yet, and a
 * page counting entitlement rows would cheerfully report "Active" to
 * somebody whose card has bounced.
 *
 * So the page asks this, and this decides. When the subscriptions table
 * arrives it is read HERE, the shape below stays as it is, and the
 * dashboard does not change at all. That is the whole point of the
 * indirection: the seam is placed before it is needed, while placing it is
 * free.
 *
 * What it deliberately does NOT do
 * --------------------------------
 * It does not invent fields a subscription would have and this cannot
 * answer - renewal amount, interval, payment method, cancel-at-period-end.
 * Every one of those would have to be faked from nothing today, and a
 * faked field is worse than an absent one: the page would be built around
 * a value that is always null, and nobody would notice when the real one
 * arrived wrong.
 */

import type { EntitlementRow } from '@/features/entitlements/server';

/** The membership as a page needs to describe it. */
export interface MembershipView {
  /**
   * Whether this is a paying, renewing membership right now.
   *
   * Derived today from "holds at least one live membership entitlement",
   * which is the best this can be answered before subscriptions exist. It
   * will become the subscription's own status, and the difference will
   * matter - see the note above about cancelled and past_due.
   */
  active: boolean;

  /**
   * When the access ends, if an end is known.
   *
   * The LATEST end date across the membership's entitlements, not the
   * earliest: the question a reader has is "when do I lose this?", and
   * they lose it when the last one lapses. A null here means membership
   * access with no recorded end, which today means somebody granted it by
   * hand and did not set one.
   */
  endsAt: Date | null;

  /** How many products the membership currently opens. */
  productCount: number;

  /** Enough to name a few of them on a dashboard without a second query. */
  products: readonly { slug: string; title: string }[];
}

/**
 * Reads the membership out of entitlement rows the caller already has.
 *
 * Takes rows rather than a user id on purpose. The dashboard lists the
 * library anyway, so a user id here would mean a second query returning
 * the same rows - and, worse, two reads at two instants that can disagree.
 * When this starts reading a subscriptions table it will take the user id
 * as well, and that is a change to this file only.
 */
export function readMembership(
  rows: readonly EntitlementRow[],
): MembershipView {
  const fromMembership = rows.filter((row) => row.source === 'membership');

  /*
   * Date.getTime() rather than comparing Dates: `a > b` on two Dates works
   * by coercion and silently does the wrong thing if either is null, which
   * endsAt is allowed to be.
   */
  const endsAt = fromMembership.reduce<Date | null>((latest, row) => {
    if (!row.endsAt) return latest;
    if (!latest) return row.endsAt;
    return row.endsAt.getTime() > latest.getTime() ? row.endsAt : latest;
  }, null);

  return {
    active: fromMembership.length > 0,
    endsAt,
    productCount: fromMembership.length,
    products: fromMembership.map((row) => ({
      slug: row.productSlug,
      title: row.productTitle,
    })),
  };
}
