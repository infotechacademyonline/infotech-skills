/**
 * render.ts
 * Turning a PDF into pictures of its pages, plus the words on them.
 * Called by: the publish pipeline (4.5a+), and nothing on a request path.
 *
 * Blueprint section 12. Members read pictures of pages, never the PDF: a
 * file sent to the browser can be saved from the network tab whatever the
 * viewer around it does. So the file never goes; images of it do.
 *
 * WHERE THIS RUNS, and why it matters.
 *
 * Rendering a 200-page workbook is minutes of CPU and hundreds of
 * megabytes. The blueprint answers that with a background job on Inngest.
 * We do not have one - but we also do not need one yet, because publishing
 * already happens in a CLI on a trusted machine rather than in a request
 * on a serverless host. The heavy work runs where there is no timeout, no
 * memory ceiling and no customer waiting.
 *
 * That is a property of where publishing happens today, not a law. An
 * admin upload page would put this back on Vercel and need the queue.
 *
 * WHY pdf.js and not MuPDF. MuPDF is the better renderer and it is
 * AGPL-3.0-or-later. This is a commercial store; pdf.js is Apache-2.0 and
 * renders the same pages. The licence decided it, not the benchmark.
 *
 * NO MEMBER IDENTITY IS BAKED IN HERE. These images are shared by every
 * reader of the version, so the per-member watermark cannot live in them -
 * it is applied when a page is served, to a copy for that member. Putting
 * a name in a published asset would mean re-rendering the workbook per
 * customer, which is exactly the cost this design avoids.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';

/**
 * The two sizes the blueprint asks for: one to read at, one to zoom into.
 *
 * Widths in pixels, and the height follows the page's own proportions -
 * workbooks are not all A4 and squeezing them to a fixed box would letterbox
 * or crop somebody's diagram.
 */
export const PAGE_IMAGE_WIDTHS = {
  reading: 1200,
  zoom: 2400,
} as const;

export type PageImageSize = keyof typeof PAGE_IMAGE_WIDTHS;

/** WebP quality. 82 is the knee: below it text edges soften, above it the file grows without looking better. */
const WEBP_QUALITY = 82;

export interface RenderedImage {
  size: PageImageSize;
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

export interface RenderedPage {
  /** 1-based, as a reader counts pages and as the URL will say. */
  pageNumber: number;
  /** The page as DISPLAYED, in PDF points: /Rotate is already applied. */
  widthPt: number;
  heightPt: number;
  /** The words on the page, for search and for the accessible text view. */
  text: string;
  images: RenderedImage[];
}

export type RenderErrorCode = 'unreadable-source' | 'empty-source';

export class RenderError extends Error {
  constructor(
    readonly code: RenderErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'RenderError';
  }
}

/**
 * pdf.js ships a browser build and a "legacy" build; the legacy one is the
 * one that runs under Node without a DOM. Imported lazily so that merely
 * importing this module - which the publish CLI does at startup - does not
 * pull in a renderer the caller may never use.
 */
/**
 * Where pdf.js keeps its copies of the 14 standard PDF fonts.
 *
 * A PDF is allowed to say "set this in Helvetica" without carrying
 * Helvetica, on the theory that every reader has one. `useSystemFonts`
 * takes that at its word and uses whatever the machine has - which is a
 * different font on a Windows laptop, a Linux CI runner and an Alpine
 * container, and on a minimal container is often nothing at all. Pages
 * would then render in a substitute face, or not at all, and the first
 * person to notice would be a customer.
 *
 * pdf.js ships the fonts. Pointing at them makes a rendered page depend
 * on the file and the library, and on nothing about the machine.
 *
 * A PLAIN PATH, not a file:// URL, and that distinction cost a CI run to
 * learn. The option is named ...Url and a URL is the obvious thing to
 * give it, but in Node pdf.js reads this with fetch, and Node's fetch
 * refuses the file: scheme outright. The URL form fails on every
 * platform; it merely fails quietly, because pdf.js warns, substitutes a
 * fallback face and carries on rendering. Measured three ways: plain path
 * - no warnings; file:// URL - "Unable to load font data"; nothing at all
 * - no warnings. Passing nothing would also work, but then the fonts come
 * from wherever pdf.js decides to look, which is the implicit behaviour
 * this function exists to replace.
 */
function standardFontsPath(): string {
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('pdfjs-dist/package.json'));

  /* A trailing slash: pdf.js appends a filename to this. */
  return `${join(root, 'standard_fonts')}/`;
}

async function openDocument(source: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(source);

  try {
    return await pdfjs.getDocument({
      /* A copy: pdf.js takes ownership of the buffer it is given. */
      data,
      standardFontDataUrl: standardFontsPath(),
      /*
       * Fail on a damaged page rather than rendering half of it.
       *
       * The default is to press on, which suits a browser showing somebody
       * a page they already have. It does not suit publishing: a workbook
       * that renders nineteen good pages and one silently broken one would
       * be sold like that. Better that publish stops and a person looks.
       *
       * (pdf.js 6 has no `isEvalSupported` option - the eval path it used
       * to guard is gone from the library - so there is nothing to turn
       * off here. Passing it would have been a no-op that read like a
       * security control.)
       */
      stopAtErrors: true,
    }).promise;
  } catch (cause) {
    /*
     * Some real-world PDFs contain a broken font descriptor. pdf.js can
     * reject those while resolving its standard-font path even though the
     * document pages themselves are readable. Retry once with the runtime's
     * font fallback and recovery mode so an otherwise useful upload is not
     * stranded by a non-essential font resource.
     */
    if (cause instanceof TypeError && /path.*argument/i.test(String(cause))) {
      try {
        return await pdfjs.getDocument({
          data: new Uint8Array(data),
          stopAtErrors: false,
          useSystemFonts: true,
        }).promise;
      } catch {
        /* Keep the original, more actionable error below. */
      }
    }

    throw new RenderError(
      'unreadable-source',
      `The file could not be read as a PDF: ${String(cause)}`,
    );
  }
}

/**
 * Every page of `source`, in order, one at a time.
 *
 * A GENERATOR rather than an array, and that is the whole memory design. A
 * 200-page workbook is 400 images at two sizes; holding them all to return
 * them in one list is how a publish of a big workbook runs the machine out
 * of memory. Yielding one page lets the caller upload it and let it go.
 */
export interface RenderOptions {
  /**
   * Which sizes to produce, as `{ name: widthInPixels }`.
   *
   * A parameter rather than a constant because the sizes are a product
   * decision, not a fact about rendering - a future admin screen may well
   * want a third one for phones. It also lets tests render at a couple of
   * hundred pixels instead of 2,400: everything they assert is about
   * geometry, numbering and encoding, none of which needs a full-size
   * image, and at full size this file alone was ~25 seconds of CPU and
   * enough contention to stop vitest spawning workers.
   */
  widths?: Record<string, number>;
}

export async function* renderPages(
  source: Uint8Array,
  options: RenderOptions = {},
): AsyncGenerator<RenderedPage> {
  const widths = options.widths ?? PAGE_IMAGE_WIDTHS;
  const pdf = await openDocument(source);

  if (pdf.numPages === 0) {
    throw new RenderError('empty-source', 'The PDF has no pages.');
  }

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);

    /*
     * scale 1 is the page as displayed: pdf.js applies /Rotate for us, so a
     * landscape page turned on its side arrives upright and the corner
     * arithmetic 4.3 needed by hand is simply not a problem here.
     */
    const base = page.getViewport({ scale: 1 });

    const images: RenderedImage[] = [];

    for (const [size, targetWidth] of Object.entries(widths)) {
      const viewport = page.getViewport({ scale: targetWidth / base.width });
      const widthPx = Math.ceil(viewport.width);
      const heightPx = Math.ceil(viewport.height);

      const canvas = createCanvas(widthPx, heightPx);
      const context = canvas.getContext('2d');

      /*
       * No white fill here, deliberately. pdf.js paints the page
       * background itself before it draws anything, and a fillRect of our
       * own was dead code - proved by a mutation that deleted it and broke
       * no test, then by rendering the same page with and without it and
       * getting identical bytes. The test that asserts the image carries
       * no transparency stays, because what matters is that the paper is
       * opaque, not who painted it.
       */
      await page.render({
        /* napi-rs's canvas is API-compatible with the DOM one pdf.js expects,
           but not type-compatible: the casts say so rather than hide it. */
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise;

      images.push({
        size: size as PageImageSize,
        bytes: await sharp(canvas.toBuffer('image/png'))
          .webp({ quality: WEBP_QUALITY })
          .toBuffer(),
        widthPx,
        heightPx,
      });
    }

    yield {
      pageNumber,
      widthPt: base.width,
      heightPt: base.height,
      text: await textOf(page),
      images,
    };

    /* Let pdf.js release the page's operator list before the next one. */
    page.cleanup();
  }
}

/**
 * The words on a page, in reading order, as pdf.js found them.
 *
 * Joined with spaces and broken at the line ends pdf.js reports, because
 * the two consumers both want prose: a search index, and the text view
 * that makes the reader usable with a screen reader at all. Neither wants
 * the array of positioned fragments the PDF actually contains.
 */
async function textOf(page: {
  getTextContent(): Promise<{ items: unknown[] }>;
}): Promise<string> {
  const content = await page.getTextContent();

  return content.items
    .map((item) => {
      const fragment = item as { str?: string; hasEOL?: boolean };
      return (fragment.str ?? '') + (fragment.hasEOL ? '\n' : '');
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
}
