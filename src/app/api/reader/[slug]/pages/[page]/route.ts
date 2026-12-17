/**
 * route.ts
 * GET /api/reader/{slug}/pages/{n} - one page of a workbook, for someone
 * entitled to read it.
 *
 * Blueprint section 12. The reader asks for one page at a time and gets a
 * redirect to a link that lasts sixty seconds. Nothing durable is handed
 * over, so a URL pasted anywhere is worthless by the time it is opened.
 *
 * Keyed by SLUG rather than the productId the blueprint writes, because
 * every other public route in this store is keyed by slug and a second
 * identifier scheme buys nothing. Slugs are already documented as stable;
 * changing one breaks links whatever the route looks like.
 *
 * It is a 302 for the same reason the download route is: the image is
 * fetched from the bucket by the browser, not proxied through us. A
 * hundred-page read would otherwise be a hundred images through a
 * serverless function.
 */
import { getCurrentUser } from '@/features/auth/server/session';
import {
  isReaderSize,
  reader,
  readerIsConfigured,
} from '@/features/reader/server';

export const dynamic = 'force-dynamic';

function headers(extra: Record<string, string> = {}): Headers {
  return new Headers({
    /*
     * Private and uncached. The URL is the same for every member, the
     * answer is not, and a shared cache that confused the two would hand
     * one member's signed link to another.
     */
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
  context: { params: Promise<{ slug: string; page: string }> },
): Promise<Response> {
  if (!readerIsConfigured()) {
    return plain(503, 'The reader is not available right now.');
  }

  const { slug, page } = await context.params;

  /*
   * Parsed strictly. `parseInt` would read "3abc" as 3 and "1e3" as 1,
   * and a page number that quietly means something else is how a reader
   * ends up asking for pages nobody can explain.
   */
  const pageNumber = /^[0-9]{1,6}$/.test(page) ? Number(page) : Number.NaN;

  if (!Number.isInteger(pageNumber) || pageNumber < 1) {
    return plain(400, 'Pages are numbered from 1.');
  }

  const requested = new URL(request.url).searchParams.get('size') ?? 'reading';
  const documentRole =
    new URL(request.url).searchParams.get('document') === 'answer-sheet'
      ? 'answer_sheet'
      : 'workbook';

  if (!isReaderSize(requested)) {
    /* A typo should not silently cost four times the bytes. */
    return plain(400, 'That is not a page size.');
  }

  const user = await getCurrentUser();

  const decision = await reader().pageFor({
    slug,
    pageNumber,
    size: requested,
    documentRole,
    userId: user?.id ?? null,
  });

  switch (decision.status) {
    case 'ready':
      return new Response(null, {
        status: 302,
        headers: headers({
          Location: decision.url,
          /*
           * The reader uses these to size the page box before the image
           * arrives, so the text does not jump as pages load. They are
           * not secret: they describe the shape of a page somebody is
           * already allowed to read.
           */
          'X-Page-Width-Pt': String(decision.widthPt),
          'X-Page-Height-Pt': String(decision.heightPt),
        }),
      });

    case 'unauthenticated':
      return plain(401, 'Sign in to read this.');

    case 'unpublished':
      console.error(
        `[reader] ${slug} (product ${decision.productId}) is entitled but ` +
          'has no published version',
      );
      return plain(404, 'Not found.');

    default:
      /*
       * One answer for "no such workbook", "not yours" and "no such
       * page". Telling them apart would let anyone map the catalogue and
       * the length of every workbook in it by reading status codes.
       */
      return plain(404, 'Not found.');
  }
}
