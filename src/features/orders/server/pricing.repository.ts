/**
 * pricing.repository.ts
 * Re-reads what a product costs, at the moment of purchase.
 * Called by: orders.service.ts, and nothing else.
 *
 * This file exists because of one working rule from blueprint section 14,
 * which is also the single most exploited bug in amateur e-commerce:
 *
 *   PRICES ARE READ FROM OUR DATABASE, NEVER TRUSTED FROM THE BROWSER.
 *
 * A price arriving in a request body is a number an attacker chose. The
 * browser is allowed to say WHICH workbook it wants; it is never allowed to
 * say what that workbook costs. So checkout takes product ids and nothing
 * else about money, and this file answers "what do these cost, right now".
 *
 * Why it lives in the orders feature rather than in catalog, which also
 * reads the prices table: the question is different. Catalog asks what to
 * SHOW a shopper. This asks what may be SOLD, which is a stricter test - and
 * the two must be allowed to diverge without one quietly loosening the
 * other.
 */
import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { prices, products } from '@/db/schema';

export interface PurchasableLine {
  productId: string;
  productSlug: string;
  productTitle: string;
  priceId: string;
  unitAmountCents: number;
  currency: string;
}

export function createPricingRepository(db: Db) {
  return {
    /**
     * The sellable price of each given product, as our database has it.
     *
     * Four conditions, and every one of them is a thing somebody could
     * otherwise buy by crafting a request:
     *
     *   products.deleted_at is null    a withdrawn workbook
     *   products.status = 'published'  an unfinished draft, at draft prices
     *   prices.active                  a superseded price kept for history,
     *                                  which is how last year's $9 sale gets
     *                                  charged today
     *   interval = 'one_time'          a membership price charged once
     *
     * Products with no sellable price are simply absent from the result. The
     * service compares what it asked for against what came back and refuses
     * the whole order - never a partial one, because silently dropping a
     * line charges the customer for less than they put in their cart and
     * grants them less than they think they bought.
     *
     * `inArray` with an empty list generates `in ()`, which is invalid SQL,
     * so the empty case returns early rather than reaching the database.
     */
    async findPurchasableLines(
      productIds: readonly string[],
      currency = 'USD',
    ): Promise<PurchasableLine[]> {
      if (productIds.length === 0) return [];

      /*
       * Duplicates in the input would produce duplicate rows and a doubled
       * subtotal. De-duplicated here so the caller cannot cause it, and the
       * unique index on (order_id, product_id) is the backstop if it ever
       * gets past this.
       */
      const unique = [...new Set(productIds)];

      return db
        .select({
          productId: products.id,
          productSlug: products.slug,
          productTitle: products.title,
          priceId: prices.id,
          unitAmountCents: prices.amountCents,
          currency: prices.currency,
        })
        .from(products)
        .innerJoin(prices, eq(prices.productId, products.id))
        .where(
          and(
            inArray(products.id, unique),
            isNull(products.deletedAt),
            eq(products.status, 'published'),
            eq(prices.active, true),
            eq(prices.currency, currency),
            eq(prices.interval, 'one_time'),
          ),
        );
    },
  };
}
