/**
 * responses.test.ts
 *
 * These look like tests of string constants, and they are not. A
 * `Cache-Control` header is the one line in an API that can hand one
 * customer's purchases to the next visitor, via a CDN that was only
 * doing what it was told. It is also invisible in review: nobody reads a
 * diff and pictures a shared cache.
 */
import { describe, expect, it } from 'vitest';
import {
  API_CODES,
  fail,
  notFound,
  ok,
  serverError,
  unauthenticated,
} from './responses';

const cacheOf = (response: Response) => response.headers.get('Cache-Control');

describe('a successful reply', () => {
  it('lets a CDN hold public data briefly', async () => {
    const response = ok({ a: 1 }, { stance: 'public' });

    expect(response.status).toBe(200);
    expect(cacheOf(response)).toContain('public');
    expect(cacheOf(response)).toContain('s-maxage=300');
    await expect(response.json()).resolves.toEqual({ data: { a: 1 } });
  });

  it('forbids storing anything derived from a session', () => {
    /*
     * `no-store` rather than `max-age=0`, because only no-store forbids
     * writing to disk - and a shared machine is where a cached copy of
     * somebody's order history does its damage.
     */
    const response = ok({ a: 1 }, { stance: 'private' });

    expect(cacheOf(response)).toContain('private');
    expect(cacheOf(response)).toContain('no-store');
    expect(cacheOf(response)).not.toContain('public');
  });

  it('tells shared caches the reply varies by cookie', () => {
    /*
     * Belt and braces next to no-store: if an intermediary ignores the
     * directive, this still stops it serving one session's reply to
     * another.
     */
    expect(ok({}, { stance: 'private' }).headers.get('Vary')).toBe('Cookie');
    expect(ok({}, { stance: 'public' }).headers.get('Vary')).toBe('Cookie');
  });

  it('refuses to let a browser sniff JSON into a document', () => {
    expect(
      ok({}, { stance: 'public' }).headers.get('X-Content-Type-Options'),
    ).toBe('nosniff');
  });

  it('includes meta only when there is a page to describe', async () => {
    const withMeta = ok([1], {
      stance: 'public',
      meta: { page: 2, perPage: 12, total: 30, pageCount: 3 },
    });
    const without = ok([1], { stance: 'public' });

    await expect(withMeta.json()).resolves.toEqual({
      data: [1],
      meta: { page: 2, perPage: 12, total: 30, pageCount: 3 },
    });
    /*
     * Absent rather than null. A client checking `if (body.meta)` should
     * not have to also check for null, and a single-resource reply has no
     * pagination to report.
     */
    await expect(without.json()).resolves.toEqual({ data: [1] });
  });
});

describe('a failure', () => {
  it('is never cached, whatever the endpoint', () => {
    /*
     * The subtle one. Cache a 404 for a product about to be published,
     * or a 401 produced by one visitor's missing cookie, and a CDN
     * serves it to everybody for five minutes.
     */
    for (const response of [
      fail(400, API_CODES.badRequest, 'nope'),
      notFound('order'),
      unauthenticated(),
      serverError(),
    ]) {
      expect(cacheOf(response)).toContain('no-store');
      expect(cacheOf(response)).not.toContain('public');
    }
  });

  it('carries a stable code and a human message', async () => {
    const response = notFound('order');

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: 'ISK-API-404', message: 'No such order.' },
    });
  });

  it('answers 401 for no session, not 403', () => {
    /*
     * 401 means "I do not know who you are"; 403 means "I do, and no".
     * A client needs the difference to decide whether to re-authenticate
     * or to give up.
     */
    expect(unauthenticated().status).toBe(401);
  });

  it('says nothing about what went wrong on a 500', async () => {
    /*
     * A database error reads like `relation "orders" does not exist`, or
     * quotes the failing SQL. The real error goes to the server log; the
     * client gets a code.
     */
    const response = serverError();
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).not.toMatch(/relation|select|postgres|stripe|sk_|whsec/i);
    expect(body).toContain('ISK-API-500');
  });
});
