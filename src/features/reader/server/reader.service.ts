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
import {
  accountReference,
  markedPageKey,
  pageImageKey,
} from '@/features/storage';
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
export type ReaderDocumentRole = 'workbook' | 'answer_sheet';

export function isReaderSize(value: unknown): value is ReaderSize {
  return (
    typeof value === 'string' &&
    (READER_SIZES as readonly string[]).includes(value)
  );
}

/** What the reader needs before it can draw anything. */
export type OpeningDecision =
  | {
      status: 'ready';
      title: string;
      pages: { pageNumber: number; widthPt: number; heightPt: number }[];
    }
  | { status: 'unauthenticated' }
  | { status: 'denied'; reason: 'no-such-product' | 'not-entitled' }
  | { status: 'unpublished'; productId: string };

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
    findCurrent(productId: string): Promise<{
      id: string;
      answerSheetStorageKey?: string | null;
    } | null>;
  };
  entitlements: {
    hasAccess(
      userId: string,
      productId: string,
      required: EntitlementAccess,
    ): Promise<boolean>;
  };
  pages: {
    listForVersion(
      versionId: string,
      documentRole?: ReaderDocumentRole,
    ): Promise<{ pageNumber: number; widthPt: number; heightPt: number }[]>;
    findPage(
      versionId: string,
      pageNumber: number,
      documentRole?: ReaderDocumentRole,
    ): Promise<{
      pageNumber: number;
      widthPt: number;
      heightPt: number;
    } | null>;
  };
  storage: Pick<StoragePort, 'signedDownloadUrl' | 'exists' | 'get' | 'put'>;
  /**
   * Burns the member's account code into a page. Injected rather than
   * imported so the tests can watch it being called, and so the one
   * expensive step in this path is visible in the dependency list.
   */
  mark(input: { bytes: Uint8Array; reference: string }): Promise<Uint8Array>;
}

export function createReaderService(deps: ReaderDeps) {
  const { products, versions, entitlements, pages, storage, mark } = deps;

  /**
   * Who are you, do you own this, and is there anything published?
   *
   * Shared by both entry points on purpose. Opening a workbook and
   * fetching one of its pages are the same question asked twice, and
   * two paywalls written separately are two paywalls that drift apart -
   * which is how a reader ends up listing the pages of a workbook it
   * then refuses to show.
   */
  async function admit(input: {
    slug: string;
    userId: string | null;
    documentRole: ReaderDocumentRole;
  }) {
    if (!input.userId) {
      return { refusal: { status: 'unauthenticated' } as const };
    }

    const product = await products.findBySlug(input.slug);

    if (!product) {
      return {
        refusal: { status: 'denied', reason: 'no-such-product' } as const,
      };
    }

    /*
     * `read_online`, not `download`. A membership grants reading and
     * nothing else, and the ranking in the entitlements feature means a
     * buyer - who holds `download` - satisfies this too. Asking for
     * `download` here would lock members out of the one thing their
     * membership is for.
     */
    if (
      !(await entitlements.hasAccess(input.userId, product.id, 'read_online'))
    ) {
      return { refusal: { status: 'denied', reason: 'not-entitled' } as const };
    }

    const version = await versions.findCurrent(product.id);

    if (!version) {
      return {
        refusal: { status: 'unpublished', productId: product.id } as const,
      };
    }

    if (
      input.documentRole === 'answer_sheet' &&
      !version.answerSheetStorageKey
    ) {
      return {
        refusal: { status: 'unpublished', productId: product.id } as const,
      };
    }

    /* The id is returned, not re-read from the input, so that callers
       get it already narrowed to a string. */
    return { product, version, userId: input.userId };
  }

  return {
    /** Everything needed to open a workbook: its title and its pages. */
    async openingFor(input: {
      slug: string;
      userId: string | null;
      documentRole?: ReaderDocumentRole;
    }): Promise<OpeningDecision> {
      const documentRole = input.documentRole ?? 'workbook';
      const admitted = await admit({ ...input, documentRole });

      if ('refusal' in admitted) return admitted.refusal;

      return {
        status: 'ready',
        title: admitted.product.title,
        pages: await pages.listForVersion(admitted.version.id, documentRole),
      };
    },

    async pageFor(input: {
      slug: string;
      pageNumber: number;
      size: ReaderSize;
      userId: string | null;
      documentRole?: ReaderDocumentRole;
    }): Promise<PageDecision> {
      const documentRole = input.documentRole ?? 'workbook';
      const admitted = await admit({ ...input, documentRole });

      if ('refusal' in admitted) return admitted.refusal;

      const { product, version, userId } = admitted;

      /*
       * Does this page exist? Asked before anything is signed, so that
       * page 400 of a 12-page workbook is our 404 rather than a signed
       * link to a missing object - which the bucket answers with its own
       * XML, in the member's browser, where it means nothing to them.
       */
      const page = await pages.findPage(
        version.id,
        input.pageNumber,
        documentRole,
      );

      if (!page) {
        return { status: 'no-such-page' };
      }

      /*
       * The member is never sent the clean page. They are sent THEIR
       * copy, with their account code burned into it, so a page that
       * turns up on a forum can be traced back to an account.
       *
       * Made on first view and kept, because marking costs about 300 ms
       * for a reading page and 1.1 s for a zoom one - acceptable once,
       * absurd on every page turn. The cost of keeping it is real and
       * recorded: one copy per member per page per size they open.
       */
      const cleanKey = pageImageKey({
        productId: product.id,
        versionId: version.id,
        pageNumber: page.pageNumber,
        size: input.size,
        documentRole,
      });

      const markedKey = markedPageKey({
        userId,
        versionId: version.id,
        pageNumber: page.pageNumber,
        size: input.size,
        documentRole,
      });

      if (!(await storage.exists(markedKey))) {
        const clean = await storage.get(cleanKey);

        await storage.put({
          key: markedKey,
          body: await mark({
            bytes: clean,
            reference: accountReference(userId),
          }),
          contentType: 'image/webp',
        });
      }

      const url = await storage.signedDownloadUrl({
        key: markedKey,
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
