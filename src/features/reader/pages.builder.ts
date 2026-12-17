/**
 * pages.builder.ts
 * Rendering a workbook's pages into the bucket, and describing them for
 * the database.
 * Called by: the publish pipeline. Never by a request.
 *
 * This is the join between 4.5a's renderer and everything that will read
 * pages later. It exists apart from the renderer because the renderer
 * knows nothing about buckets or keys, and apart from publish because
 * publish knows nothing about images.
 */
import { pageImageKey } from '@/features/storage';
import type { RenderedPage } from './render';

/** Just enough of the storage port to put an object.
 *  Narrow on purpose: a module that cannot read or sign cannot leak. */
export interface PageStorage {
  put(input: {
    key: string;
    body: Uint8Array;
    contentType: string;
  }): Promise<void>;
}

export interface BuiltPage {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  text: string;
}

export interface BuildPagesInput {
  productId: string;
  versionId: string;
  body: Uint8Array;
  documentRole?: 'workbook' | 'answer_sheet';
}

export interface PagesBuilderDeps {
  storage: PageStorage;
  render(source: Uint8Array): AsyncIterable<RenderedPage>;
}

/**
 * Render every page, store every image, and return what the database
 * needs to know.
 *
 * WHAT IS KEPT AND WHAT IS NOT. The images are uploaded and dropped as we
 * go - that is why the renderer is a generator - while the text and the
 * dimensions are kept, because they are rows and rows are written at the
 * end. For a 200-page workbook that means ~87 MB passes through and a few
 * hundred KB is retained. Keeping the images to write them all at the end
 * would undo 4.5a's whole memory design.
 *
 * WHY THE ROWS ARE NOT WRITTEN HERE. The page rows point at a version row
 * that publish has not created yet, so writing them here would mean
 * creating the version first and leaving a version with no pages if
 * rendering then failed. Returning them lets publish write the version
 * and its pages together, and a failure part-way leaves nothing but
 * orphaned images under a version id that never existed - invisible to
 * every reader, and cheap to sweep.
 */
export async function buildPages(
  deps: PagesBuilderDeps,
  input: BuildPagesInput,
): Promise<BuiltPage[]> {
  const built: BuiltPage[] = [];

  for await (const page of deps.render(input.body)) {
    for (const image of page.images) {
      await deps.storage.put({
        key: pageImageKey({
          productId: input.productId,
          versionId: input.versionId,
          pageNumber: page.pageNumber,
          size: image.size,
          ...(input.documentRole ? { documentRole: input.documentRole } : {}),
        }),
        body: image.bytes,
        contentType: 'image/webp',
      });
    }

    built.push({
      pageNumber: page.pageNumber,
      widthPt: page.widthPt,
      heightPt: page.heightPt,
      text: page.text,
    });
  }

  return built;
}
