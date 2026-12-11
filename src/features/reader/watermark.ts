/**
 * watermark.ts
 * Burns a member's account code into one page image.
 * Called by: the reader, the first time a member opens a page.
 *
 * Blueprint section 12. The point is not to stop a determined copier -
 * nothing served to a browser can do that - but to make a leaked page
 * traceable to an account, so that the person who shares a whole
 * workbook can be told which account did it.
 *
 * It is BURNED IN rather than drawn over the image in the page. A CSS
 * overlay is removed by anyone who opens developer tools, which makes it
 * decoration rather than a deterrent.
 */
import sharp from 'sharp';

/**
 * How dark the mark is.
 *
 * Measured rather than guessed: at 0.3 on a 1200-pixel page, 318 of the
 * 24,000 pixels in the corner move below 220 - faint enough to read
 * past, dark enough to survive a screenshot and a JPEG re-encode.
 */
const MARK_OPACITY = 0.3;

/** Text height as a fraction of the page width, so the mark is the same
 *  size relative to the page at every resolution we serve. */
const MARK_SCALE = 1 / 60;

/**
 * SVG is XML, so five characters decide whether this is text or markup.
 *
 * The reference is ours (ISK- plus hex), but escaping is not conditional
 * on today's format being safe: the day somebody puts a name or an email
 * in a mark, this is what stops the mark from rewriting the document.
 */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface MarkPageInput {
  /** The clean page image, as the renderer wrote it. */
  bytes: Uint8Array;
  /** The member's account code - accountReference(), e.g. ISK-9C3A17B4. */
  reference: string;
}

/** Text height for a page this wide, so the mark is the same size
 *  relative to the page at every resolution we serve. */
export function markFontSize(widthPx: number): number {
  return Math.max(12, Math.round(widthPx * MARK_SCALE));
}

/**
 * The mark on its own, as a small SVG - not a page-sized overlay.
 *
 * Small on purpose. It is rasterised before it is composited, so that
 * markPage can look at it and see whether any ink came out; doing that
 * to a page-sized overlay would mean decoding millions of transparent
 * pixels to inspect a few hundred.
 */
export function markOverlay(input: { widthPx: number; reference: string }): {
  svg: Buffer;
  width: number;
  height: number;
} {
  const fontSize = markFontSize(input.widthPx);

  /* Generous, because the box only has to CONTAIN the text - it is
     transparent, and the text is right-aligned inside it. */
  const width = Math.ceil(fontSize * 0.75 * (input.reference.length + 1));
  const height = Math.ceil(fontSize * 1.6);

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
      `<text x="${width}" y="${Math.round(height * 0.72)}" text-anchor="end" ` +
      `font-family="sans-serif" font-size="${fontSize}" ` +
      `fill="#000" fill-opacity="${MARK_OPACITY}">${escapeXml(input.reference)}</text>` +
      '</svg>',
  );

  return { svg, width, height };
}

/**
 * Can this host actually draw letters?
 *
 * Measured, after a first attempt at this guard was wrong. The deploy
 * image is node:24-alpine, which has NO fonts - /usr/share/fonts does
 * not exist. The obvious check is "did any ink come out", and it does
 * not work: on that image librsvg prints `Fontconfig error: Cannot load
 * default config file`, then draws a row of empty rectangles - tofu -
 * and returns a valid PNG. Measured: 432 ink pixels with no fonts
 * against 911 with them. Ink is not evidence of letters.
 *
 * What distinguishes tofu is that every character becomes the SAME box.
 * So this draws two strings that no real font renders alike and
 * compares the pixels. Identical means the host cannot draw glyphs -
 * whether because it has no fonts, or because it rendered nothing at
 * all, which compares equal too.
 *
 * Verified both ways inside the real image: without fonts the rasters
 * are identical, with font-dejavu they differ.
 *
 * Done once per process, not per page: it is a fact about the machine.
 */
let glyphCheck: Promise<boolean> | null = null;

function sample(text: string): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="34">` +
      `<text x="4" y="24" font-family="sans-serif" font-size="20" ` +
      `fill="#000">${text}</text></svg>`,
  );
}

export function forgetGlyphCheck(): void {
  glyphCheck = null;
}

export function canDrawGlyphs(): Promise<boolean> {
  glyphCheck ??= (async () => {
    const [narrow, wide] = await Promise.all([
      sharp(sample('IIII')).png().toBuffer(),
      sharp(sample('WWWW')).png().toBuffer(),
    ]);

    return Buffer.compare(narrow, wide) !== 0;
  })();

  return glyphCheck;
}

/**
 * The clean page in, the member's copy out.
 *
 * Measured on this laptop: about 300 ms for a 1,200-pixel page and about
 * 1.1 s for a 2,400-pixel one. That is per page and per member, which is
 * why the result is kept in the bucket rather than made again on every
 * view - and why it is made when a page is first opened rather than for
 * every page of a workbook at once.
 */
export async function markPage(
  input: MarkPageInput,
  /*
   * Injected rather than reached for through the module. A test that
   * needs a host which cannot draw has to be able to say so, and
   * spying on an ES module export does not change what this function
   * calls - it binds the local name.
   */
  canDraw: () => Promise<boolean> = canDrawGlyphs,
): Promise<Uint8Array> {
  /*
   * The image is asked how big it is, rather than being told.
   *
   * The page row stores the page's size in POINTS, which is what the
   * reader needs to lay out a box, and is not the size of this picture.
   * Passing those in would put the mark in the wrong place on every page
   * - and an overlay whose size disagrees with the image is a class of
   * bug that only shows up as a mark half off the paper.
   */
  const source = sharp(input.bytes);
  const { width, height } = await source.metadata();

  if (!width || !height) {
    throw new Error('A page image without a size cannot be marked.');
  }

  const {
    svg,
    width: markWidth,
    height: markHeight,
  } = markOverlay({
    widthPx: width,
    reference: input.reference,
  });

  if (!(await canDraw())) {
    /*
     * Refusing is the right answer. A page served with a row of empty
     * boxes where the account code should be looks marked, is not, and
     * nobody finds out until a leak needs tracing and cannot be.
     */
    throw new Error(
      'This host cannot draw text, so the watermark would be unreadable ' +
        'and the page effectively unmarked. Install fonts (font-dejavu).',
    );
  }

  const raster = await sharp(svg).png().toBuffer();

  const inset = Math.round(markFontSize(width) * 0.8);

  const marked = await source
    .composite([
      {
        input: raster,
        top: height - markHeight - inset,
        left: width - markWidth - inset,
      },
    ])
    .webp({ quality: 82 })
    .toBuffer();

  return new Uint8Array(marked);
}
