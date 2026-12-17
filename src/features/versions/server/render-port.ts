/**
 * render-port.ts
 * Wires the PDF renderer to the publish service.
 * Called by: the admin upload worker, and scripts/publish-workbook.ts.
 *
 * WHY ITS OWN FILE, AND NOT THE FEATURE BARREL. Importing this drags
 * @napi-rs/canvas and a native Skia binary behind it. Next traces imports
 * per route, so putting it in `versions/server` would pull ~40 MB of
 * native code into the trace of every page that reads a version - the
 * shop, the product page, the reader. Here, only the two callers that
 * actually render pay for it.
 *
 * `@napi-rs/canvas` and `pdfjs-dist` are both declared in
 * next.config.ts under serverExternalPackages. Without that, Turbopack
 * tries to bundle the binary and the build fails. With it, the standalone
 * output carries the right platform binary - verified by building and
 * finding skia.<platform>.node inside .next/standalone.
 *
 * An older comment in the publish script said this could not be done at
 * all. It can; it just has to be declared.
 */
import type { Db } from '@/db/client';
import { buildPages } from '@/features/reader/pages.builder';
import { renderPages } from '@/features/reader/render';
import { createPagesRepository } from '@/features/reader/server/pages.repository';
import type { StoragePort } from '@/features/storage/server';

export interface RenderProgress {
  /** Called after each page is rendered and its images stored. */
  onPage?: (pageNumber: number) => void | Promise<void>;
}

/**
 * The pages port the publish service expects.
 *
 * `onPage` exists so a long render can say where it has got to. Forty
 * pages is a minute and a half of silence otherwise, which is
 * indistinguishable from a hang to the person who pressed the button.
 */
export function createPagesPort(
  db: Db,
  storage: StoragePort,
  progress: RenderProgress = {},
) {
  const pageRows = createPagesRepository(db);

  async function* countingRender(source: Uint8Array) {
    let n = 0;
    for await (const page of renderPages(source)) {
      n += 1;
      yield page;
      /*
       * Reported AFTER the yield, so the number means "this page is
       * rendered and its images are in the bucket", not "we are about to
       * try". A progress bar that counts attempts overstates itself and
       * then appears to go backwards when one fails.
       */
      await progress.onPage?.(n);
    }
  }

  return {
    build: (input: {
      productId: string;
      versionId: string;
      body: Uint8Array;
      documentRole?: 'workbook' | 'answer_sheet';
    }) => buildPages({ storage, render: countingRender }, input),

    save: async (input: {
      versionId: string;
      documentRole?: 'workbook' | 'answer_sheet';
      pages: {
        pageNumber: number;
        widthPt: number;
        heightPt: number;
        text: string;
      }[];
    }) => {
      await pageRows.createAll(
        input.pages.map((page) => ({
          versionId: input.versionId,
          documentRole: input.documentRole ?? 'workbook',
          ...page,
        })),
      );
    },
  };
}
