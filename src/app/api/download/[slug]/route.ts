/**
 * route.ts (/api/download/[slug])
 * The paywall, as an HTTP endpoint: check, then hand over a short-lived link.
 * Called by: the library page's download button, and anybody who guesses it.
 *
 * A redirect rather than a stream, and the trade is worth stating
 * ---------------------------------------------------------------
 * This answers 302 with a signed bucket URL instead of piping the bytes
 * through the application.
 *
 *   redirect   the file never touches our server: no memory spike on a
 *              60 MB PDF, no request timeout, no bandwidth bill on the app
 *              tier. The cost is that the signed URL is visible to the
 *              client, so it is a bearer token somebody could paste - which
 *              is why it lives for five minutes and not a day.
 *   stream     total control, and a PDF we are about to stamp per buyer
 *              cannot be a redirect to a shared object anyway.
 *
 * So this will NOT stay a redirect for every file. 4.3 stamps PDFs with the
 * buyer's name, and a stamped file is generated per person - at which point
 * this route either streams or redirects to a per-buyer object. Written down
 * because "downloads are a redirect" is about to stop being true.
 *
 * Every refusal is the same refusal
 * ---------------------------------
 * No such workbook, never bought it, and bought it but nothing published
 * all answer 404 with the same four words. A 403 would admit the thing
 * exists, which lets anyone with a list of slugs sort it into real and fake
 * by reading status codes. The one exception is a visitor who is not signed
 * in at all: they get 401, because there is a useful thing for them to do.
 */

import { getCurrentUser } from '@/features/auth/server/session';
import { downloads, downloadsAreConfigured } from '@/features/downloads/server';

/* Never cached, never prerendered. A cached paywall is not a paywall. */
export const dynamic = 'force-dynamic';

/**
 * Headers every answer carries.
 *
 * `no-store` rather than `max-age=0`, because only no-store forbids writing
 * to disk - and what would be written here is either a redirect holding a
 * signed URL or a refusal specific to one person's session. `Vary: Cookie`
 * is belt and braces for any cache that ignores the first instruction.
 */
function headers(extra: Record<string, string> = {}): Headers {
  return new Headers({
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  });
}

function plain(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: headers({ 'Content-Type': 'text/plain; charset=utf-8' }),
  });
}

export async function GET(
  request: Request,
  /*
   * Written out rather than `RouteContext<'/api/download/[slug]'>`. That
   * helper resolves against types Next GENERATES during `next dev`,
   * `next build` or `next typegen` - and CI runs `pnpm typecheck` as its
   * own job before `pnpm build`, so the generated union does not exist yet
   * and the helper fails to compile there while passing on a laptop whose
   * .next directory is warm. The same decision as /api/v1/products/[slug].
   */
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  if (!downloadsAreConfigured()) {
    /*
     * 503, not 404. A deployment missing its bucket is temporarily unable
     * to do this, not permanently without the feature - and telling a
     * paying customer their workbook does not exist is both false and the
     * message that produces a refund request instead of a support ticket.
     */
    return plain(503, 'Downloads are not available right now.');
  }

  const { slug } = await context.params;
  const query = new URL(request.url).searchParams;
  const requestedAsset = query.get('asset');
  const documentRole =
    requestedAsset === 'answer-sheet' ? 'answer_sheet' : 'workbook';

  /*
   * A release can carry more than the two files it used to, so a request
   * may name one by id. Nothing is trusted about the id here beyond its
   * shape: the service checks it belongs to this product's current
   * release before any bytes are signed for.
   */
  const requestedFile = query.get('file');
  const fileId =
    requestedFile &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      requestedFile,
    )
      ? requestedFile
      : undefined;

  /*
   * `getCurrentUser`, not `requireUser`. requireUser redirects to the
   * sign-in page, which is right for a page and useless to an HTTP client:
   * a fetch would follow the redirect and receive 200 and a login form,
   * which looks like success. Its `disableCookieCache` also matters here -
   * a revoked session must stop working immediately on the one endpoint
   * that hands out files.
   */
  const user = await getCurrentUser();

  /*
   * The whole user, not just the id, because 4.3 writes their name and
   * email into every page of the file they are about to receive.
   */
  const decision = await downloads().requestFor({
    slug,
    documentRole,
    ...(fileId ? { fileId } : {}),
    user: user ? { id: user.id, name: user.name, email: user.email } : null,
  });

  switch (decision.status) {
    case 'ready':
      /*
       * 302 rather than 307. Both are temporary and a GET stays a GET
       * either way, but 302 is what every download manager, curl default
       * and corporate proxy has handled for twenty years, and this is not
       * the place to be interesting.
       */
      return new Response(null, {
        status: 302,
        headers: headers({ Location: decision.url }),
      });

    case 'unauthenticated':
      return plain(401, 'Sign in to download this.');

    /*
     * 429, not 403. The difference matters to anything that reads status
     * codes without reading English: 403 says "not yours", which would be
     * wrong and alarming for somebody who paid. 429 says "yours, but not
     * right now".
     *
     * Retry-After is sent only for the hourly limit, because only the
     * hourly limit ends on its own. A per-product limit that advertised a
     * retry time would be telling the customer to wait for something that
     * is never going to happen; they need support, and the message says so.
     */
    case 'limit-reached': {
      const extra =
        decision.retryAfterSeconds === null
          ? {}
          : { 'Retry-After': String(decision.retryAfterSeconds) };

      const body =
        decision.scope === 'product'
          ? `You have downloaded this ${decision.limit} times, which is the ` +
            'limit for one purchase. It is still yours to read online, and ' +
            'support can reset the count if you need the file again.'
          : `You have downloaded ${decision.limit} files in the last hour, ` +
            'which is the most this account can do. Please try again shortly.';

      return new Response(body, {
        status: 429,
        headers: headers({
          'Content-Type': 'text/plain; charset=utf-8',
          ...extra,
        }),
      });
    }

    case 'unpublished':
      /*
       * The one refusal that is our fault. The customer is entitled and
       * there is no file - so it still answers 404, because there is
       * genuinely nothing to send, but it is logged loudly. A paying
       * customer reaching this should be a thing we know before they do.
       */
      console.error(
        `[download] ${slug} (product ${decision.productId}) is entitled but ` +
          'has no published version',
      );
      return plain(404, 'Not found.');

    default:
      /*
       * `denied`, for either reason, and deliberately indistinguishable
       * from a workbook that does not exist. No log line naming the user
       * either: a paywall that writes "user X probed workbook Y" on every
       * miss is a privacy problem of its own making.
       */
      return plain(404, 'Not found.');
  }
}
