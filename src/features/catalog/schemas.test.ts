/**
 * schemas.test.ts
 * Unit tests for filter parsing. No database: these are pure functions, and
 * keeping them that way means they run in milliseconds.
 *
 * The behaviour under test is mostly about hostile or clumsy input, because
 * the shop's filters come from the address bar and anyone can type there.
 */
import { describe, expect, it } from 'vitest';
import { PRODUCTS_PER_PAGE } from './constants';
import { parseShopFilters, shopFiltersSchema } from './schemas';

describe('shopFiltersSchema', () => {
  it('fills in sensible defaults for an empty shop URL', () => {
    const filters = shopFiltersSchema.parse({});
    expect(filters.sort).toBe('popular');
    expect(filters.page).toBe(1);
    expect(filters.perPage).toBe(PRODUCTS_PER_PAGE);
    expect(filters.track).toBeUndefined();
  });

  it('turns the string "2" from a query string into the number 2', () => {
    const filters = shopFiltersSchema.parse({ page: '2' });
    expect(filters.page).toBe(2);
    expect(typeof filters.page).toBe('number');
  });

  it('refuses a perPage large enough to dump the whole catalogue', () => {
    /* ?perPage=100000 is a cheap way to make the server do a lot of work. */
    const filters = shopFiltersSchema.parse({ perPage: '100000' });
    expect(filters.perPage).toBe(PRODUCTS_PER_PAGE);
  });

  it('rejects slugs that are not slugs', () => {
    expect(
      shopFiltersSchema.safeParse({ track: 'Cyber Security' }).success,
    ).toBe(false);
    expect(
      shopFiltersSchema.safeParse({ track: '../../etc/passwd' }).success,
    ).toBe(false);
    expect(
      shopFiltersSchema.safeParse({ track: 'cybersecurity' }).success,
    ).toBe(true);
  });

  it('rejects a level outside the database enum', () => {
    expect(shopFiltersSchema.safeParse({ level: 'expert' }).success).toBe(
      false,
    );
    expect(shopFiltersSchema.safeParse({ level: 'beginner' }).success).toBe(
      true,
    );
  });
});

describe('parseShopFilters', () => {
  it('never throws, because the shop must render for any URL', () => {
    const nonsense = {
      page: 'banana',
      perPage: '-5',
      sort: 'by-vibes',
      level: 'wizard',
      track: 'NOT A SLUG',
    };
    const filters = parseShopFilters(nonsense);

    /* Bad values fall back; the page shows the default view, not a 500. */
    expect(filters.page).toBe(1);
    expect(filters.perPage).toBe(PRODUCTS_PER_PAGE);
    expect(filters.sort).toBe('popular');
    expect(filters.level).toBeUndefined();
    expect(filters.track).toBeUndefined();
  });

  it('keeps the valid parts of a partly invalid URL', () => {
    const filters = parseShopFilters({
      track: 'career',
      level: 'wizard',
      page: '3',
    });
    expect(filters.page).toBe(3);
    expect(filters.level).toBeUndefined();
    /*
     * track survives: dropping every filter because one was wrong would
     * silently widen the shopper's search.
     */
    expect(filters.track).toBe('career');
  });

  it('takes the first value when a param is repeated', () => {
    /* ?track=a&track=b arrives as an array from Next.js. */
    const filters = parseShopFilters({ track: ['career', 'cybersecurity'] });
    expect(filters.track).toBe('career');
  });

  it('trims whitespace from a search and drops an empty one', () => {
    expect(parseShopFilters({ q: '  python  ' }).q).toBe('python');
    expect(parseShopFilters({ q: '   ' }).q).toBeUndefined();
  });
});
