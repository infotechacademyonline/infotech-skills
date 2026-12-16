/**
 * seed.ts
 * Fills a local database with the real catalogue so there is something to
 * build against. Blueprint section 10: "Seed script creates the 19 products,
 * 6 tracks, 2 plans and test users for local work."
 * Called by: `pnpm db:seed`.
 *
 * Two properties this script must have, and neither is automatic:
 *
 *   idempotent  running it twice leaves the same database as running it
 *               once. Everything is keyed on slug and upserted, so a seed
 *               that is re-run after a schema change does not duplicate
 *               nineteen workbooks
 *   safe        it only ever touches rows it owns. It never truncates, so
 *               pointing it at a database that has real orders cannot
 *               destroy them. `pnpm services:reset` is the blunt instrument,
 *               and it is deliberately a different command
 *
 * Not seeded yet: membership plans and test users. Their tables arrive with
 * Better Auth in phase 2 and Stripe in phase 3; seeding them now would mean
 * inventing tables ahead of the features that define them.
 */
import { existsSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { createDbClient } from './client';
import { prices, products, productTracks, tracks } from './schema';
import { PRODUCTS, TRACKS } from './seed-data';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error(
    'DATABASE_URL is not set. Copy .env.example to .env.local and run `pnpm services:up`.',
  );
}

/*
 * A production database is not a thing to seed by accident. The guard is
 * cheap and the mistake is not.
 */
if (process.env.NODE_ENV === 'production' && !process.env.ISK_SEED_ALLOW_PROD) {
  throw new Error('Refusing to seed with NODE_ENV=production.');
}

const { db, sql: connection } = createDbClient(url);

async function seed() {
  /*
   * One transaction for the whole seed. Either the catalogue is complete or
   * the database is untouched — never nineteen products with four of them
   * missing prices because the process died halfway.
   */
  await db.transaction(async (tx) => {
    /* ---- tracks ------------------------------------------------------- */
    const insertedTracks = await tx
      .insert(tracks)
      .values(TRACKS.map((t) => ({ ...t })))
      .onConflictDoUpdate({
        target: tracks.slug,
        set: {
          name: sql`excluded.name`,
          icon: sql`excluded.icon`,
          colourToken: sql`excluded.colour_token`,
          sortOrder: sql`excluded.sort_order`,
        },
      })
      .returning({ id: tracks.id, slug: tracks.slug });

    /*
     * `excluded` is the row Postgres was about to insert. Writing
     * `set: { name: sql`excluded.name` }` means "keep whatever the seed data
     * now says", which is what makes editing seed-data.ts and re-running
     * actually update the database rather than silently do nothing.
     */
    const trackIdBySlug = new Map(insertedTracks.map((t) => [t.slug, t.id]));

    /* ---- products ----------------------------------------------------- */
    const insertedProducts = await tx
      .insert(products)
      .values(
        PRODUCTS.map((p) => ({
          slug: p.slug,
          title: p.title,
          type: p.type ?? 'pdf',
          level: p.level,
          /* Published so the shop has something to show locally. */
          status: 'published' as const,
          isFree: p.isFree ?? false,
          sortOrder: p.n,
        })),
      )
      .onConflictDoUpdate({
        target: products.slug,
        set: {
          title: sql`excluded.title`,
          type: sql`excluded.type`,
          level: sql`excluded.level`,
          status: sql`excluded.status`,
          isFree: sql`excluded.is_free`,
          sortOrder: sql`excluded.sort_order`,
        },
      })
      .returning({ id: products.id, slug: products.slug });

    const productIdBySlug = new Map(
      insertedProducts.map((p) => [p.slug, p.id]),
    );

    /* ---- which product is in which track ------------------------------ */
    const links = PRODUCTS.flatMap((p) =>
      p.trackSlugs.map((trackSlug) => {
        const productId = productIdBySlug.get(p.slug);
        const trackId = trackIdBySlug.get(trackSlug);
        if (!productId || !trackId) {
          /*
           * A typo in trackSlugs would otherwise insert nothing and leave a
           * product quietly absent from the shop's filters. Fail loudly.
           */
          throw new Error(
            `Cannot link product "${p.slug}" to track "${trackSlug}": not found.`,
          );
        }
        return { productId, trackId };
      }),
    );

    await tx
      .insert(productTracks)
      .values(links)
      /* The pair is the primary key, so a re-run has nothing to change. */
      .onConflictDoNothing();

    /* ---- prices ------------------------------------------------------- */
    const priceRows = PRODUCTS.filter((p) => p.priceCents !== null).map((p) => {
      const productId = productIdBySlug.get(p.slug);
      if (!productId) {
        throw new Error(`No product id for "${p.slug}".`);
      }
      return {
        productId,
        amountCents: p.priceCents as number,
        currency: 'USD',
        interval: 'one_time' as const,
        active: true,
      };
    });

    /*
     * The conflict target is the PARTIAL unique index
     * prices_one_active_idx, so targetWhere must repeat its predicate — that
     * is how Postgres knows which index is meant. Without it the insert
     * fails with "no unique or exclusion constraint matching the ON CONFLICT
     * specification", because a plain (product_id, currency, interval) index
     * does not exist.
     */
    await tx
      .insert(prices)
      .values(priceRows)
      .onConflictDoUpdate({
        target: [prices.productId, prices.currency, prices.interval],
        targetWhere: sql`active`,
        set: { amountCents: sql`excluded.amount_cents` },
      });

    return {
      tracks: insertedTracks.length,
      products: insertedProducts.length,
      links: links.length,
      prices: priceRows.length,
    };
  });
}

/*
 * Wrapped in a function rather than written as top-level await because this
 * project is CommonJS (no "type": "module" in package.json), and CommonJS
 * has no top-level await. A script wants this shape anyway: it is the only
 * way to set an exit code, and an exit code is how CI learns that a seed
 * failed rather than printing a stack trace and reporting success.
 */
async function main() {
  try {
    await seed();

    /* Report what is in the database, not what we meant to put there. */
    const [counts] = await db.execute<{
      tracks: number;
      products: number;
      links: number;
      prices: number;
    }>(sql`
      select
        (select count(*) from tracks)          as tracks,
        (select count(*) from products)        as products,
        (select count(*) from product_tracks)  as links,
        (select count(*) from prices)          as prices
    `);

    console.warn('Seed complete. Rows now in the database:', counts);
  } finally {
    /* Without this the pool keeps the process alive and the script hangs. */
    await connection.end();
  }
}

main().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exitCode = 1;
});
