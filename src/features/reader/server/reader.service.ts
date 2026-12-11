import 'server-only';

/**
 * reader.service.ts
 * Who may see one page of one workbook, and where that page lives.
 * Called by: the reader page route.
 *
 * Blueprint section 12. The reader asks for one page at a time and is
 * answered with a link that stops working almost immediately. That is the
 * difference between "a member can read this" and "a member has this":
 * nothing durable is ever handed over, so a leaked URL is worth sixty
 * seconds of one page.
 *
 * The shape deliberately mirrors the download service, because they are
 * the same decision asked twice - who is this, do they own it, is there
 * anything to give them - and two paywalls that read differently are two
 * paywalls that drift apart.
 */
import type { EntitlementAccess } from '@/features/entitlements';
import { pageImageKey } from '@/features/storage';
import type { StoragePort } from '@/features/storage/server/storage.port';

/**
 * How long a page link lives. Sixty seconds, from the blueprint.
 *
 * Long enough for a slow phone to fetch an image, short enough that
 * pasting the URL into a chat is pointless by the time anyone clicks it.
 * Pages are requested in bulk as somebody reads, so this is also the
 * window in which a whole workbook could be hoovered up - which is what
 * the per-user page rate limit is for, and that is not built yet.
 */
export const PAGE_URL_SECONDS = 60;

/** The sizes a reader may ask for. Anything else is a bad request, not a
 *  silent fallback: a typo should not quietly cost four times the bytes. */
export const READER_SIZES = ['reading', 'zoom'] as const;
export type ReaderSize = (typeof READER_SIZES)[number];

export function isReaderSize(value: unknown): value is ReaderSize {
  return (
    typeof value === 'string' &&
    (READER_SIZES as readonly string[]).includes(value)
  );
}

export type PageDecision =
  | {
      status: 'ready';
      url: string;
      pageNumber: number;
      widthPt: number;
      heightPt: number;
      expiresInSeconds: number;
    }
  | { status: 'unauthenticated' }
  | { status: 'denied'; reason: 'no-such-product' | 'not-entitled' }
  | { status: 'unpublished'; productId: string }
  | { status: 'no-such-page' };

export interface ReaderDeps {
  products: {
    findBySlug(slug: string): Promise<{ id: string; title: string } | null>;
  };
  versions: {
    findCurrent(productId: string): Promise<{ id: string } | null>;
  };
  entitlements: {
    hasAccess(
      userId: string,
      productId: string,
      required: EntitlementAccess,
    ): Promise<boolean>;
  };
  pages: {
    findPage(
      versionId: string,
      pageNumber: number,
    ): Promise<{
      pageNumber: number;
      widthPt: number;
      heightPt: number;
    } | null>;
  };
  storage: Pick<StoragePort, 'signedDownloadUrl'>;
}

export function createReaderService(deps: ReaderDeps) {
  const { products, versions, entitlements, pages, storage } = deps;

  return {
    async pageFor(input: {
      slug: string;
      pageNumber: number;
      size: ReaderSize;
      userId: string | null;
    }): Promise<PageDecision> {
      if (!input.userId) {
        return { status: 'unauthenticated' };
      }

      const product = await products.findBySlug(input.slug);

      if (!product) {
        return { status: 'denied', reason: 'no-such-product' };
      }

      /*
       * `read_online`, not `download`. A membership grants reading and
       * nothing else, and the ranking in the entitlements feature means a
       * buyer - who holds `download` - satisfies this too. Asking for
       * `download` here would lock members out of the one thing their
       * membership is for.
       */
      const allowed = await entitlements.hasAccess(
        input.userId,
        product.id,
        'read_online',
      );

      if (!allowed) {
        return { status: 'denied', reason: 'not-entitled' };
      }

      const version = await versions.findCurrent(product.id);

      if (!version) {
        return { status: 'unpublished', productId: product.id };
      }

      /*
       * Does this page exist? Asked before anything is signed, so that
       * page 400 of a 12-page workbook is our 404 rather than a signed
       * link to a missing object - which the bucket answers with its own
       * XML, in the member's browser, where it means nothing to them.
       */
      const page = await pages.findPage(version.id, input.pageNumber);

      if (!page) {
        return { status: 'no-such-page' };
      }

      const url = await storage.signedDownloadUrl({
        key: pageImageKey({
          productId: product.id,
          versionId: version.id,
          pageNumber: page.pageNumber,
          size: input.size,
        }),
        expiresInSeconds: PAGE_URL_SECONDS,
        /*
         * No filename, deliberately. `filename` makes the signed URL ask
         * for Content-Disposition: attachment, which is right for a
         * workbook somebody is saving and wrong for an image an <img> tag
         * has to display - the browser would offer to save every page
         * instead of showing it.
         */
      });

      return {
        status: 'ready',
        url,
        pageNumber: page.pageNumber,
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        expiresInSeconds: PAGE_URL_SECONDS,
      };
    },
  };
}
