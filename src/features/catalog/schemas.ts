/**
 * schemas.ts
 * Zod schemas for everything entering the catalog from outside, plus the
 * types inferred from them.
 * Called by: the service, the shop page's searchParams parsing, tests.
 *
 * Blueprint section 13: "Zod on every form, action, route, webhook and env
 * variable". The shop's filters arrive as URL query strings — `?track=cyber
 * &level=beginner&page=2` — which means they arrive as whatever anyone cares
 * to type. Parsing them here turns untrusted strings into a typed object or
 * a clear error, once, instead of every caller doing its own `Number(...)`
 * and hoping.
 *
 * One schema gives both the runtime check and the TypeScript type, so the
 * two cannot drift apart.
 */
import { z } from 'zod';
import {
  DEFAULT_SORT,
  MAX_PRODUCTS_PER_PAGE,
  PRODUCT_TYPES,
  PRODUCTS_PER_PAGE,
  SORT_OPTIONS,
} from './constants';

/** The level values the database enum accepts. Kept in step with product_level. */
export const PRODUCT_LEVELS = [
  'beginner',
  'beginner_intermediate',
  'intermediate',
  'all_levels',
] as const;

/**
 * A slug in a URL. Restricted on purpose: lowercase letters, digits and
 * single hyphens. It is interpolated into no SQL — Drizzle parameterises
 * everything — but a slug that cannot contain surprises is still easier to
 * reason about, and it rejects nonsense before a pointless database round
 * trip.
 */
export const slugSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Not a valid slug');

/**
 * The shop's filters.
 *
 * `coerce` on page because a query string is always text: `?page=2` gives
 * "2", and `"2" > 1` is a comparison TypeScript will allow and JavaScript
 * will get wrong in other contexts. catch() keeps the shop working rather
 * than erroring when someone edits the URL by hand — a malformed page
 * number should show page 1, not a 500.
 */
export const shopFiltersSchema = z.object({
  track: slugSchema.optional(),
  level: z.enum(PRODUCT_LEVELS).optional(),
  type: z.enum(PRODUCT_TYPES).optional(),
  /** Free-text search, fed to Postgres full-text search. */
  q: z.string().trim().min(1).max(200).optional(),
  sort: z.enum(SORT_OPTIONS).default(DEFAULT_SORT).catch(DEFAULT_SORT),
  page: z.coerce.number().int().positive().default(1).catch(1),
  perPage: z.coerce
    .number()
    .int()
    .positive()
    .max(MAX_PRODUCTS_PER_PAGE)
    .default(PRODUCTS_PER_PAGE)
    .catch(PRODUCTS_PER_PAGE),
});

export type ShopFilters = z.infer<typeof shopFiltersSchema>;

/**
 * Parses URL search params into filters, never throwing.
 *
 * The shop is a public page reachable by anyone editing the address bar. A
 * bad filter should quietly fall back to the default view, not break the
 * page — so every field that can sensibly default has `.catch()`, and the
 * fields that cannot (track, level, q) simply drop out when invalid.
 */
export function parseShopFilters(
  input: Record<string, string | string[] | undefined>,
): ShopFilters {
  const first = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value;

  const candidate = {
    track: first(input.track),
    level: first(input.level),
    type: first(input.type),
    q: first(input.q),
    sort: first(input.sort),
    page: first(input.page),
    perPage: first(input.perPage),
  };

  const result = shopFiltersSchema.safeParse(candidate);
  if (result.success) {
    return result.data;
  }

  /*
   * One bad filter must not discard the good ones.
   *
   * track, level and q have no sensible default — they are either a valid
   * value or absent — so they cannot use `.catch()` the way page and sort
   * do. They are therefore validated one at a time here, and only the
   * offending field is dropped.
   *
   * An earlier version rebuilt the filters from sort/page/perPage alone,
   * which meant `?track=career&level=wizard` lost the track too and
   * silently showed the shopper the entire catalogue. Widening someone's
   * search without telling them is worse than ignoring one typo.
   */
  const keepIfValid = <T>(
    schema: z.ZodType<T>,
    value: unknown,
  ): T | undefined => {
    const parsed = schema.safeParse(value);
    return parsed.success ? parsed.data : undefined;
  };

  return shopFiltersSchema.parse({
    track: keepIfValid(slugSchema, candidate.track),
    level: keepIfValid(z.enum(PRODUCT_LEVELS), candidate.level),
    type: keepIfValid(z.enum(PRODUCT_TYPES), candidate.type),
    q: keepIfValid(z.string().trim().min(1).max(200), candidate.q),
    sort: candidate.sort,
    page: candidate.page,
    perPage: candidate.perPage,
  });
}
