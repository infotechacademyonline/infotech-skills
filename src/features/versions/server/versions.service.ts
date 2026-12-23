import 'server-only';

/**
 * versions.service.ts
 * Publishing a file as a release of a workbook.
 * Called by: the upload CLI now, the admin panel when it exists.
 *
 * The order of operations is the whole design, so it is written down before
 * the code: BYTES FIRST, ROW SECOND.
 *
 * The obvious shape is the other way round - write the version row, then
 * upload - because then the row holds the id the storage key is built from.
 * It is wrong, and the asymmetry is the argument:
 *
 *   row without bytes    a customer pays, clicks download, gets a 404.
 *                        The catalogue says the workbook exists and the
 *                        bucket disagrees, and only a customer complaint
 *                        reveals it.
 *   bytes without a row  an orphaned object costing a fraction of a cent
 *                        a month, invisible to every customer, removable
 *                        by a sweep whenever somebody gets round to it.
 *
 * So the id is generated up front, the bytes go up, their arrival is
 * CONFIRMED, and only then does the database claim the file exists.
 */
import { createHash } from 'node:crypto';
import type { BuiltPage } from '@/features/reader/pages.builder';
import {
  answerSheetKey,
  isSafeStorageKey,
  safeDownloadFilename,
  workbookKey,
} from '@/features/storage';
import type { StoragePort } from '@/features/storage/server';
import {
  looksLikeContentType,
  PUBLISHABLE_EXTENSIONS,
  publishableContentType,
} from '../content-types';
import type { NewVersion, VersionRow } from './versions.repository';

export class VersionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'VersionError';
    this.code = code;
  }
}

/** The subset of the versions repository this needs. */
export interface VersionsRepositoryForService {
  nextId(): Promise<string>;
  create(input: NewVersion): Promise<VersionRow>;
}

/** What publishing needs to know about a product, and no more. */
export interface ProductsForVersions {
  findIdBySlug(slug: string): Promise<{
    id: string;
    title: string;
    includesAnswerSheet?: boolean;
  } | null>;
}

/**
 * Turning the file into pages, so members can read it without being sent
 * the file. Blueprint section 12.
 *
 * Two methods rather than one because they happen either side of the
 * version row: `build` renders and uploads before the row exists (so a
 * failure leaves no version at all), `save` writes the page rows once it
 * does. A single method would have to create the version itself, and a
 * version that exists with no pages is a workbook that opens to nothing.
 */
export interface PagesForVersions {
  build(input: {
    productId: string;
    versionId: string;
    body: Uint8Array;
    documentRole?: 'workbook' | 'answer_sheet';
  }): Promise<BuiltPage[]>;
  save(input: {
    versionId: string;
    documentRole?: 'workbook' | 'answer_sheet';
    pages: BuiltPage[];
  }): Promise<void>;
}

export interface PublishInput {
  /** The workbook, named the way a person names it. */
  productSlug: string;
  /** Editor-facing label: '1.0', '2026 edition'. Free text by design. */
  versionLabel: string;
  /** The file itself. */
  body: Uint8Array;
  /** The name it arrived as, used only to work out the extension. */
  filename: string;
  pageCount?: number | null;
  changelog?: string | null;
  /** Promote it to the version downloads will serve. */
  makeCurrent?: boolean;
  answerSheet?: { body: Uint8Array; filename: string } | null;
}

export interface PublishResult extends VersionRow {
  /** What a browser would save this as. Handy for a CLI to echo. */
  downloadFilename: string;
}

export function createVersionsService(deps: {
  repository: VersionsRepositoryForService;
  products: ProductsForVersions;
  storage: StoragePort;
  pages: PagesForVersions;
}) {
  const { repository, products, storage, pages } = deps;

  return {
    async publish(input: PublishInput): Promise<PublishResult> {
      if (input.versionLabel.trim() === '') {
        throw new VersionError(
          'ISK-VER-400',
          'A version needs a label, even if it is only "1.0".',
        );
      }

      if (input.body.length === 0) {
        /*
         * The database's `product_versions_size_positive` check would
         * refuse this anyway, but only AFTER the bytes were uploaded. An
         * empty file is almost always a transfer that failed, and failing
         * before the upload keeps the bucket clean.
         */
        throw new VersionError('ISK-VER-400', 'That file is empty.');
      }

      const kind = publishableContentType(input.filename);

      if (!kind) {
        throw new VersionError(
          'ISK-VER-415',
          `This store publishes ${PUBLISHABLE_EXTENSIONS.join(' and ')} files. ` +
            `"${input.filename}" is neither.`,
        );
      }

      if (!looksLikeContentType(input.body, kind.extension)) {
        /*
         * The extension says one thing and the first four bytes say
         * another. Usually a Word document saved as .pdf or an HTML error
         * page written over a download - both of which reach a customer as
         * "my file is corrupt", days later, with nothing to point at.
         */
        throw new VersionError(
          'ISK-VER-422',
          `That file is named .${kind.extension} but does not begin like one.`,
        );
      }

      const product = await products.findIdBySlug(input.productSlug);

      if (!product) {
        throw new VersionError(
          'ISK-VER-404',
          `No workbook has the slug "${input.productSlug}".`,
        );
      }

      if (product.includesAnswerSheet && !input.answerSheet) {
        throw new VersionError(
          'ISK-VER-400',
          'This product requires an answer sheet for every release.',
        );
      }

      if (input.answerSheet) {
        if (input.answerSheet.body.length === 0) {
          throw new VersionError('ISK-VER-400', 'The answer sheet is empty.');
        }
        const answerKind = publishableContentType(input.answerSheet.filename);
        if (answerKind?.extension !== 'pdf') {
          throw new VersionError(
            'ISK-VER-415',
            'Answer sheets must be uploaded as PDF files.',
          );
        }
        if (!looksLikeContentType(input.answerSheet.body, 'pdf')) {
          throw new VersionError(
            'ISK-VER-422',
            'The answer sheet is not a readable PDF.',
          );
        }
      }

      /*
       * The id comes from the database's own uuidv7(), not from
       * crypto.randomUUID(). Mixing v4 and v7 ids in one column would mean
       * `order by id` silently stops approximating `order by created_at`,
       * which is a thing several queries here quietly rely on.
       */
      const id = await repository.nextId();

      const storageKey = workbookKey({
        productId: product.id,
        versionId: id,
        extension: kind.extension,
      });

      /* Belt and braces: the key builder already guarantees this. */
      if (!isSafeStorageKey(storageKey)) {
        throw new VersionError('ISK-VER-500', 'Built an unusable storage key.');
      }

      const checksumSha256 = createHash('sha256')
        .update(input.body)
        .digest('hex');

      await storage.put({
        key: storageKey,
        body: input.body,
        contentType: kind.contentType,
      });

      /*
       * Confirm the bytes are actually there before the database says so.
       * An upload that resolves is not the same claim as an object that
       * exists, and this is the one moment where the difference is cheap to
       * check and expensive to get wrong.
       */
      if (!(await storage.exists(storageKey))) {
        throw new VersionError(
          'ISK-VER-502',
          'The upload reported success and the object is not there.',
        );
      }

      let answerSheetStorageKey: string | null = null;
      let answerSheetChecksumSha256: string | null = null;
      let answerSheetBuilt: BuiltPage[] = [];

      if (input.answerSheet) {
        const answerKey = answerSheetKey({
          productId: product.id,
          versionId: id,
        });
        answerSheetStorageKey = answerKey;
        answerSheetChecksumSha256 = createHash('sha256')
          .update(input.answerSheet.body)
          .digest('hex');

        await storage.put({
          key: answerKey,
          body: input.answerSheet.body,
          contentType: 'application/pdf',
        });

        if (!(await storage.exists(answerKey))) {
          throw new VersionError(
            'ISK-VER-502',
            'The answer sheet upload reported success and the object is not there.',
          );
        }

        answerSheetBuilt = await pages.build({
          productId: product.id,
          versionId: id,
          documentRole: 'answer_sheet',
          body: input.answerSheet.body,
        });
      }

      /*
       * Pages, for everything except a PDF - which is to say, for nothing
       * else yet. An epub has no pages to render and pdf.js cannot open
       * one, so it is published as a download and nothing more. That is
       * the same gap 4.3 left when it served epubs unstamped, and it is
       * recorded as one rather than hidden by a silent skip.
       *
       * Rendering happens BEFORE the version row, so a workbook that
       * cannot be rendered is not published at all. The alternative -
       * publish now, render later, hope - is how a store ends up selling
       * a workbook that opens to a blank reader.
       */
      const built =
        kind.extension === 'pdf'
          ? await pages.build({
              productId: product.id,
              versionId: id,
              documentRole: 'workbook',
              body: input.body,
            })
          : [];

      const row = await repository.create({
        id,
        productId: product.id,
        versionLabel: input.versionLabel.trim(),
        storageKey,
        filename: input.filename,
        fileSizeBytes: input.body.length,
        checksumSha256,
        answerSheetStorageKey,
        answerSheetFilename: input.answerSheet?.filename ?? null,
        answerSheetFileSizeBytes: input.answerSheet?.body.length ?? null,
        answerSheetPageCount:
          answerSheetBuilt.length > 0 ? answerSheetBuilt.length : null,
        answerSheetChecksumSha256,
        /*
         * What was rendered beats what the caller claimed. A page count
         * typed by hand is a guess; this one is the number of pictures
         * that exist in the bucket, which is what the reader will page
         * through.
         */
        pageCount: built.length > 0 ? built.length : (input.pageCount ?? null),
        changelog: input.changelog ?? null,
        makeCurrent: input.makeCurrent ?? false,
      });

      if (built.length > 0) {
        await pages.save({
          versionId: id,
          documentRole: 'workbook',
          pages: built,
        });
      }

      if (answerSheetBuilt.length > 0) {
        await pages.save({
          versionId: id,
          documentRole: 'answer_sheet',
          pages: answerSheetBuilt,
        });
      }

      return {
        ...row,
        downloadFilename: safeDownloadFilename(
          `${product.title} ${row.versionLabel}`,
          kind.extension,
        ),
      };
    },
  };
}
