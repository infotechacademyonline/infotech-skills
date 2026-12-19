/**
 * _enums.ts
 * Enums shared by more than one table.
 *
 * priceInterval lives here rather than in prices.ts because plans.ts
 * needs it too, and prices.ts needs plans.ts for its foreign key. Left
 * where it was, those two files import each other, and the enum - which
 * is evaluated the moment the module loads, unlike the lazy arrow in a
 * `references()` call - comes out undefined on whichever side loses the
 * race. That failure reads as "Cannot access 'priceInterval' before
 * initialization", which says nothing about the cycle that caused it.
 */
import { pgEnum } from 'drizzle-orm/pg-core';

/**
 * one_time for a workbook you buy and keep; month and year for
 * memberships. Named to match Stripe's own vocabulary so there is
 * nothing to translate at the boundary - a mismatch there is a bug
 * nobody sees until checkout.
 */
export const priceInterval = pgEnum('price_interval', [
  'one_time',
  'month',
  'year',
]);
