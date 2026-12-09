/**
 * The four replies /api/v1 is allowed to give, and the cache rules.
 *
 * Centralised so that no handler invents its own envelope, its own error
 * shape, or - the one that actually bites - its own caching. A single
 * `Cache-Control` mistake on an endpoint that returns somebody's orders
 * can have a CDN serve one customer's purchases to the next visitor, and
 * that is not a bug you find by reading a diff of five separate handlers.
 */
import type { ApiError, ApiSuccess, PageMeta } from '../index';

/**
 * Stable error codes. The prefix matches the house convention used by
 * CheckoutError and OrderError, so a code in a log says which layer
 * produced it without anybody having to guess.
 */
export const API_CODES = {
  badRequest: 'ISK-API-400',
  unauthenticated: 'ISK-API-401',
  notFound: 'ISK-API-404',
  serverError: 'ISK-API-500',
} as const;

/**
 * Two caching stances, and nothing in between.
 *
 * `public` is for the catalogue: the same bytes for everybody, so a CDN
 * may hold them for five minutes and serve a stale copy for a further
 * minute while it refreshes. That is what makes a product list cheap.
 *
 * `private` is for anything derived from a session. `no-store` rather
 * than `private, max-age=0`, because `no-store` also forbids writing to
 * disk - and a shared machine is exactly where a cached copy of somebody's
 * order history does damage.
 */
const CACHE = {
  public: 'public, s-maxage=300, stale-while-revalidate=60',
  private: 'private, no-store',
} as const;

export type CacheStance = keyof typeof CACHE;

function headers(stance: CacheStance): HeadersInit {
  return {
    'Cache-Control': CACHE[stance],
    /*
     * Tells a shared cache that the reply varies by cookie. Belt and
     * braces alongside `no-store`: if some intermediary ignores the
     * directive, this still stops it mixing two sessions up.
     */
    Vary: 'Cookie',
    /*
     * The response is JSON, so a browser must never be talked into
     * rendering it as a document. Cheap, and closes the one XSS shape a
     * JSON endpoint has.
     */
    'X-Content-Type-Options': 'nosniff',
  };
}

/** A success. `meta` only for a page of a longer list. */
export function ok<T>(
  data: T,
  options: { stance: CacheStance; meta?: PageMeta },
): Response {
  const body: ApiSuccess<T> = options.meta
    ? { data, meta: options.meta }
    : { data };

  return Response.json(body, { headers: headers(options.stance) });
}

/**
 * A failure.
 *
 * Always `private, no-store`, whatever the endpoint. An error is the one
 * reply you least want a CDN to remember: cache a 404 for a product that
 * is about to be published, or a 401 produced by one visitor's missing
 * cookie, and it is served to everybody for the next five minutes.
 */
export function fail(status: number, code: string, message: string): Response {
  const body: ApiError = { error: { code, message } };

  return Response.json(body, { status, headers: headers('private') });
}

export const unauthenticated = (): Response =>
  fail(401, API_CODES.unauthenticated, 'Sign in to use this endpoint.');

/**
 * Used for "no such thing" AND for "not yours".
 *
 * The same reply for both is deliberate, and it is the same reasoning the
 * page guards use. A 403 on somebody else's order confirms that the order
 * exists, so anybody holding a list of ids can learn which are real by
 * reading the status code. A 404 tells them nothing they did not bring
 * with them.
 */
export const notFound = (what: string): Response =>
  fail(404, API_CODES.notFound, `No such ${what}.`);

/**
 * For an unexpected throw.
 *
 * The caller's `message` never reaches the client: a database error
 * reads like `relation "orders" does not exist` or quotes the failing
 * SQL, and neither belongs in a public reply. The real error is logged
 * server-side; the client gets a code and nothing else.
 */
export const serverError = (): Response =>
  fail(500, API_CODES.serverError, 'Something went wrong on our side.');
