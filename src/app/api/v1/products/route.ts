/**
 * GET /api/v1/products - the catalogue, paged and filtered.
 *
 * A thin shell over the SAME service the shop page uses. That is the
 * entire design: `catalog().getShopPage(filters)` is called here and in
 * src/app/(store)/shop/page.tsx, so the two surfaces cannot drift. If
 * this file ever starts doing its own querying, the API has become a
 * second implementation of the shop and will disagree with it within a
 * month.
 *
 * `force-dynamic` because the reply depends on the query string, and
 * because the layout this does NOT share with the pages still has to
 * reach the database at request time rather than at build time - the
 * mistake that cost two red builds in 3.2.
 */

import { notFound, ok, serverError } from '@/features/api/server/responses';
import { productSummaryJson } from '@/features/api/server/serialisers';
import { parseShopFilters } from '@/features/catalog/schemas';
import { catalog } from '@/features/catalog/server';
import { TrackNotFoundError } from '@/features/catalog/server/catalog.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  /*
   * Reusing the shop page's parser, deliberately, and it is worth naming
   * the trade. `parseShopFilters` never throws: a nonsense `sort` falls
   * back to the default rather than producing a 400.
   *
   * A purist would say an API should reject what it cannot understand,
   * and for a write endpoint that is right. For this read endpoint,
   * matching the page wins: /api/v1/products?sort=nonsense and
   * /shop?sort=nonsense should not disagree about what the catalogue is.
   * It also caps `perPage`, which stops `?perPage=100000` being a cheap
   * way to make us run an expensive query.
   */
  const url = new URL(request.url);
  const filters = parseShopFilters(Object.fromEntries(url.searchParams));

  try {
    const page = await catalog().getShopPage(filters);

    return ok(page.products.map(productSummaryJson), {
      stance: 'public',
      meta: {
        page: page.page,
        perPage: page.perPage,
        total: page.total,
        pageCount: page.pageCount,
      },
    });
  } catch (error) {
    /*
     * A filter naming a track that does not exist is a 404, not an empty
     * list - the same judgement the shop page makes. Returning `[]` would
     * tell a client its filter worked and matched nothing, which is a
     * different and misleading claim.
     */
    if (error instanceof TrackNotFoundError) {
      return notFound('track');
    }

    console.error('[api/v1/products]', error);
    return serverError();
  }
}
