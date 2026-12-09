/**
 * GET /api/v1/products/:slug - one product.
 *
 * Addressed by slug rather than by id, which is a contract decision
 * rather than a convenience. A slug is already public - it is in the
 * shop URL - whereas the primary key is ours, and an API that hands out
 * internal ids finds clients depending on them.
 */

import { notFound, ok, serverError } from '@/features/api/server/responses';
import { productDetailJson } from '@/features/api/server/serialisers';
import { catalog } from '@/features/catalog/server';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  /*
   * `params` is a PROMISE in this version of Next, not an object - await
   * it or you get `undefined` from a property that looks present.
   *
   * Next also offers `RouteContext<'/api/v1/products/[slug]'>`, which
   * types the params from the route literal and would catch a typo in the
   * path. It is not used here, and the reason is worth keeping: that
   * helper resolves against a union Next GENERATES during a build, into
   * .next/types. CI runs `pnpm typecheck` as its own job before anything
   * calls `next build`, so the union does not exist yet and the type
   * resolves to `unknown` - `error TS2344: does not satisfy the
   * constraint 'AppRouteHandlerRoutes'`.
   *
   * It compiles on a laptop that has built once and fails in CI, which is
   * the exact shape of the three failures 3.2 cost. Writing the params
   * type by hand depends on nothing generated.
   */
  const { slug } = await context.params;

  try {
    const product = await catalog().getProductPage(slug);

    /*
     * The service answers null rather than throwing, because "no such
     * product" is an ordinary outcome for a public URL. The page turns
     * that into its 404 screen; this turns it into a status code.
     */
    if (!product) {
      return notFound('product');
    }

    return ok(productDetailJson(product), { stance: 'public' });
  } catch (error) {
    console.error('[api/v1/products/:slug]', error);
    return serverError();
  }
}
