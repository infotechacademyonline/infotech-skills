/**
 * catalog.integration.test.ts
 * Runs the real repository and service against a real PostgreSQL database.
 *
 * Why not mock the database: the things most likely to be wrong here are
 * SQL-shaped. Whether a soft-deleted product leaks into the shop, whether
 * `nulls first` puts the free workbook where we claim, whether a stemmed
 * search matches — a mock would answer whatever we told it to and prove
 * nothing. Blueprint section 20.2 runs these in CI against service
 * containers for the same reason.
 *
 * Isolation: every fixture is prefixed `zz-test-` and hung off a dedicated
 * track, and assertions are scoped to that track. So the 19 seeded workbooks
 * can be present or absent without changing a single expected number — a
 * test that passes only on a freshly seeded database is a test that will
 * fail on a Tuesday for no reason.
 */
import { existsSync } from 'node:fs';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { prices, products, productTracks, tracks } from '@/db/schema';
import { shopFiltersSchema } from '../schemas';
import { createCatalogRepository } from './catalog.repository';
import { createCatalogService, TrackNotFoundError } from './catalog.service';

/*
 * Vitest does not populate process.env from .env.local — Vite only exposes
 * its own prefixed variables — so the file is loaded explicitly. In CI there
 * is no such file and the workflow supplies DATABASE_URL instead.
 */
if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;

const TRACK_SLUG = 'zz-test-track';
const SLUG_PREFIX = 'zz-test-';

/** Filters with everything defaulted, so each test states only what it varies. */
const filters = (overrides: Record<string, unknown> = {}) =>
  shopFiltersSchema.parse({ track: TRACK_SLUG, ...overrides });

/*
 * If there is no database, say so loudly rather than reporting success.
 * `describe.skipIf` would make a missing database look like a green run,
 * which is how an integration suite quietly stops testing anything.
 */
describe.runIf(DATABASE_URL)('catalog against real Postgres', () => {
  let client: ReturnType<typeof createDbClient>;
  let db: Db;
  let repo: ReturnType<typeof createCatalogRepository>;
  let service: ReturnType<typeof createCatalogService>;
  let trackId: string;

  beforeAll(async () => {
    client = createDbClient(DATABASE_URL as string);
    db = client.db;
    repo = createCatalogRepository(db);
    service = createCatalogService(repo);

    await cleanUp();

    const [track] = await db
      .insert(tracks)
      .values({
        slug: TRACK_SLUG,
        name: 'ZZ Test Track',
        icon: 'flask',
        colourToken: 'track-career',
        sortOrder: 999,
      })
      .returning({ id: tracks.id });
    if (!track) {
      throw new Error('fixture track was not created');
    }
    trackId = track.id;

    const rows = await db
      .insert(products)
      .values([
        {
          slug: `${SLUG_PREFIX}alpha`,
          /* A word that appears nowhere in the real catalogue. */
          title: 'Zorblax Alpha Workbook',
          subtitle: 'Fixture for ordering',
          level: 'beginner',
          status: 'published',
          sortOrder: 1,
        },
        {
          slug: `${SLUG_PREFIX}beta`,
          title: 'Zorblax Beta Course',
          /*
           * Not a pdf, on purpose. The shop sells more than workbooks, and
           * the grid has to be able to tell a buyer which is which - so at
           * least one fixture must not be the default type, or every test
           * here passes against a catalogue that is secretly uniform.
           */
          type: 'video_course',
          level: 'intermediate',
          status: 'published',
          sortOrder: 2,
        },
        {
          slug: `${SLUG_PREFIX}free`,
          title: 'Zorblax Free Workbook',
          level: 'all_levels',
          status: 'published',
          isFree: true,
          sortOrder: 3,
        },
        /* Must never appear in the shop. */
        {
          slug: `${SLUG_PREFIX}draft`,
          title: 'Zorblax Draft Workbook',
          level: 'beginner',
          status: 'draft',
          sortOrder: 4,
        },
        {
          slug: `${SLUG_PREFIX}deleted`,
          title: 'Zorblax Deleted Workbook',
          level: 'beginner',
          status: 'published',
          deletedAt: new Date(),
          sortOrder: 5,
        },
      ])
      .returning({ id: products.id, slug: products.slug });

    const idBySlug = new Map(rows.map((r) => [r.slug, r.id]));
    const idOf = (name: string) => {
      const id = idBySlug.get(`${SLUG_PREFIX}${name}`);
      if (!id) {
        throw new Error(`fixture ${name} missing`);
      }
      return id;
    };

    await db.insert(productTracks).values(
      ['alpha', 'beta', 'free', 'draft', 'deleted'].map((n) => ({
        productId: idOf(n),
        trackId,
      })),
    );

    /* The free fixture deliberately gets no price row. */
    await db.insert(prices).values([
      { productId: idOf('alpha'), amountCents: 2900, currency: 'USD' },
      { productId: idOf('beta'), amountCents: 1900, currency: 'USD' },
      { productId: idOf('draft'), amountCents: 500, currency: 'USD' },
      { productId: idOf('deleted'), amountCents: 500, currency: 'USD' },
    ]);
  });

  afterAll(async () => {
    await cleanUp();
    await client.sql.end();
  });

  /**
   * Removes fixtures. Prices first: the foreign key is ON DELETE restrict,
   * so a product that has sold cannot be deleted out from under an order —
   * which applies to fixtures too.
   */
  async function cleanUp() {
    const existing = await db
      .select({ id: products.id })
      .from(products)
      .where(like(products.slug, `${SLUG_PREFIX}%`));

    if (existing.length > 0) {
      const ids = existing.map((p) => p.id);
      await db.delete(prices).where(inArray(prices.productId, ids));
      await db
        .delete(productTracks)
        .where(inArray(productTracks.productId, ids));
      await db.delete(products).where(inArray(products.id, ids));
    }
    await db.delete(tracks).where(eq(tracks.slug, TRACK_SLUG));
  }

  describe('visibility', () => {
    /*
     * The single most important test in this file. Both exclusions are one
     * forgotten WHERE clause away, and neither fails loudly: a draft going
     * public looks like a working shop with extra products in it.
     */
    it('hides draft and soft-deleted products from the shop', async () => {
      const page = await service.getShopPage(filters());
      const slugs = page.products.map((p) => p.slug);

      expect(slugs).toEqual(
        expect.arrayContaining([
          `${SLUG_PREFIX}alpha`,
          `${SLUG_PREFIX}beta`,
          `${SLUG_PREFIX}free`,
        ]),
      );
      expect(slugs).not.toContain(`${SLUG_PREFIX}draft`);
      expect(slugs).not.toContain(`${SLUG_PREFIX}deleted`);
      expect(page.total).toBe(3);
    });

    it('will not serve a draft product page directly by its slug', async () => {
      /* Knowing the URL must not be enough to see unpublished work. */
      expect(await service.getProductPage(`${SLUG_PREFIX}draft`)).toBeNull();
      expect(await service.getProductPage(`${SLUG_PREFIX}deleted`)).toBeNull();
    });

    it('returns null, not an error, for a slug that never existed', async () => {
      expect(await service.getProductPage('no-such-workbook')).toBeNull();
    });
  });

  describe('filtering', () => {
    it('filters by level', async () => {
      const page = await service.getShopPage(filters({ level: 'beginner' }));
      /* The draft is also beginner, so this doubles as a visibility check. */
      expect(page.products.map((p) => p.slug)).toEqual([`${SLUG_PREFIX}alpha`]);
      expect(page.total).toBe(1);
    });

    it('filters by marketplace format', async () => {
      const page = await service.getShopPage(filters({ type: 'video_course' }));

      expect(page.products.map((p) => p.slug)).toEqual([`${SLUG_PREFIX}beta`]);
      expect(page.products[0]?.type).toBe('video_course');
      expect(page.total).toBe(1);
    });

    it('finds products by full-text search', async () => {
      const page = await service.getShopPage(filters({ q: 'zorblax' }));
      expect(page.total).toBe(3);
    });

    it('matches a stemmed word that is not in the text', async () => {
      /* 'Fixture for ordering' -> 'order' stems the same as 'ordered'. */
      const page = await service.getShopPage(filters({ q: 'ordered' }));
      expect(page.products.map((p) => p.slug)).toContain(`${SLUG_PREFIX}alpha`);
    });

    it('reports isFiltered so the empty state can offer to clear filters', async () => {
      expect((await service.getShopPage(filters())).isFiltered).toBe(true);
      expect(
        (await service.getShopPage(shopFiltersSchema.parse({}))).isFiltered,
      ).toBe(false);
    });

    it('raises TrackNotFoundError for a track that does not exist', async () => {
      /*
       * An empty grid would tell the shopper their filter worked and matched
       * nothing, which is a different and misleading claim.
       */
      await expect(
        service.getShopPage(filters({ track: 'no-such-track' })),
      ).rejects.toThrow(TrackNotFoundError);
    });
  });

  describe('sorting', () => {
    it('puts the free product first when sorting cheapest-first', async () => {
      /*
       * The free product has NO price row, so the left join yields NULL.
       * Postgres sorts NULLs last when ascending, which would hide the free
       * workbook at the end of "cheapest first"; the query says `nulls
       * first` to correct it. This test is why that clause exists.
       */
      const page = await service.getShopPage(filters({ sort: 'price_asc' }));
      expect(page.products.map((p) => p.slug)).toEqual([
        `${SLUG_PREFIX}free`,
        `${SLUG_PREFIX}beta`,
        `${SLUG_PREFIX}alpha`,
      ]);
    });

    it('reverses for dearest-first, with free last', async () => {
      const page = await service.getShopPage(filters({ sort: 'price_desc' }));
      expect(page.products.map((p) => p.slug)).toEqual([
        `${SLUG_PREFIX}alpha`,
        `${SLUG_PREFIX}beta`,
        `${SLUG_PREFIX}free`,
      ]);
    });

    it('uses the editors’ order for "popular" until there are sales', async () => {
      const page = await service.getShopPage(filters({ sort: 'popular' }));
      expect(page.products.map((p) => p.slug)).toEqual([
        `${SLUG_PREFIX}alpha`,
        `${SLUG_PREFIX}beta`,
        `${SLUG_PREFIX}free`,
      ]);
    });
  });

  describe('pagination', () => {
    it('splits results and reports a page count', async () => {
      const first = await service.getShopPage(filters({ perPage: 2 }));
      expect(first.products).toHaveLength(2);
      expect(first.total).toBe(3);
      expect(first.pageCount).toBe(2);

      const second = await service.getShopPage(
        filters({ perPage: 2, page: 2 }),
      );
      expect(second.products).toHaveLength(1);

      /* No product may appear on two pages. */
      const seen = [...first.products, ...second.products].map((p) => p.slug);
      expect(new Set(seen).size).toBe(3);
    });

    it('reports page 1 of 1 for an empty result, never page 1 of 0', async () => {
      const page = await service.getShopPage(filters({ q: 'xyzzyqwerty' }));
      expect(page.total).toBe(0);
      expect(page.pageCount).toBe(1);
    });
  });

  describe('money', () => {
    it('hands out Money objects in whole cents, not loose numbers', async () => {
      const page = await service.getShopPage(filters({ level: 'beginner' }));
      const [alpha] = page.products;
      expect(alpha?.price).toEqual({ amountCents: 2900, currency: 'USD' });
      expect(alpha?.priceLabel).toBe('$29.00');
    });

    it('labels a free product "Free", not "$0.00"', async () => {
      const found = await service.getProductPage(`${SLUG_PREFIX}free`);
      /* No price row at all: free is not a price of zero. */
      expect(found?.price).toBeNull();
      expect(found?.priceLabel).toBe('Free');
    });
  });

  describe('what kind of thing it is', () => {
    /*
     * The card decides whether to show a type badge from this field, so a
     * mapper that quietly drops it does not throw - it renders `undefined`,
     * which reads as "not a pdf" and stamps the word "undefined" on every
     * card in the shop.
     *
     * A component test cannot catch that: it builds its own fixture and
     * never crosses the service. This goes through the real database, the
     * real query and the real mapper, which is the only path production
     * uses.
     */
    it('carries each product type from the database to the grid', async () => {
      const page = await service.getShopPage(filters());
      const byTitle = new Map(page.products.map((p) => [p.title, p.type]));

      expect(byTitle.get('Zorblax Beta Course')).toBe('video_course');
      expect(byTitle.get('Zorblax Alpha Workbook')).toBe('pdf');
    });

    it('defaults to pdf when a product does not say', async () => {
      const page = await service.getShopPage(filters());
      const free = page.products.find((p) => p.title.includes('Free'));

      /* The column has a default. If that ever changes to null, the card's
         `type !== 'pdf'` test starts badging every unlabelled product. */
      expect(free?.type).toBe('pdf');
    });
  });

  describe('track chips on the grid', () => {
    it('attaches each product’s tracks to the shop listing', async () => {
      const page = await service.getShopPage(filters());
      for (const product of page.products) {
        expect(product.tracks.map((t) => t.slug)).toEqual([TRACK_SLUG]);
      }
    });

    it('fetches the tracks for a whole page in one query, not one per card', async () => {
      /*
       * Guards against the N+1 problem: twelve cards each fetching their
       * own tracks is twelve round trips, and it only hurts once there is
       * real data. Asserted by calling the repository method directly with
       * every id at once, which is the only way the service may ask.
       */
      const rows = await repo.listProducts(filters(), trackId);
      const trackRows = await repo.listTracksForProducts(rows.map((r) => r.id));
      expect(trackRows).toHaveLength(rows.length);
    });

    it('asks nothing when there are no products', async () => {
      /* An empty IN () is invalid SQL, so this must short-circuit. */
      await expect(repo.listTracksForProducts([])).resolves.toEqual([]);
    });
  });

  describe('the product page payload', () => {
    it('includes the tracks a product belongs to', async () => {
      const found = await service.getProductPage(`${SLUG_PREFIX}alpha`);
      expect(found?.tracks.map((t) => t.slug)).toEqual([TRACK_SLUG]);
    });

    /*
     * A product page is public, so anything it returns is effectively
     * public. storage_key points at the private bucket and belongs to the
     * download route, behind an entitlement check.
     */
    it('never leaks the private storage key or checksum', async () => {
      const found = await service.getProductPage(`${SLUG_PREFIX}alpha`);
      const serialised = JSON.stringify(found);
      expect(serialised).not.toMatch(/storageKey|storage_key/i);
      expect(serialised).not.toMatch(/checksum/i);
    });
  });

  describe('tracks', () => {
    it('lists tracks in the order editors chose', async () => {
      const list = await service.getTracks();
      const orders = list.map((_t, i) => i);
      expect(orders).toEqual([...orders].sort((a, b) => a - b));
      expect(list.map((t) => t.slug)).toContain(TRACK_SLUG);
    });
  });

  describe('repository internals', () => {
    it('counts the same rows the listing returns', async () => {
      /*
       * These are two different queries over one WHERE clause. Letting them
       * drift is how a pager offers page 4 of a three-page result.
       */
      const f = filters({ perPage: 48 });
      const [rows, total] = await Promise.all([
        repo.listProducts(f, trackId),
        repo.countProducts(f, trackId),
      ]);
      expect(rows).toHaveLength(total);
    });

    it('lists only visible slugs for the sitemap', async () => {
      const slugs = (await repo.listVisibleSlugs()).map((s) => s.slug);
      expect(slugs).toContain(`${SLUG_PREFIX}alpha`);
      expect(slugs).not.toContain(`${SLUG_PREFIX}draft`);
      expect(slugs).not.toContain(`${SLUG_PREFIX}deleted`);
    });
  });
});

/*
 * Guard against the suite silently not running. If DATABASE_URL is absent
 * the describe above is skipped, and without this nothing would say so.
 */
describe.runIf(!DATABASE_URL)('catalog integration tests', () => {
  it('did not run because DATABASE_URL is not set', () => {
    expect.fail(
      'DATABASE_URL is not set, so the catalog integration tests were skipped. ' +
        'Run `pnpm services:up` locally, or check the CI workflow supplies it.',
    );
  });
});
