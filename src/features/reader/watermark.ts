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

export function markOverlay(input: {
  widthPx: number;
  heightPx: number;
  reference: string;
}): Buffer {
  const fontSize = Math.max(12, Math.round(input.widthPx * MARK_SCALE));
  const inset = Math.round(fontSize * 0.8);

  /*
   * sans-serif, resolved by whatever fonts the machine has. On a host
   * with no fonts installed this renders NOTHING and every other part of
   * this still succeeds - the same silent degradation that hid a broken
   * font path in 4.5a for a whole CI run. watermark.test.ts counts dark
   * pixels for exactly that reason.
   */
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${input.widthPx}" height="${input.heightPx}">` +
      `<text x="${input.widthPx - inset}" y="${input.heightPx - inset}" ` +
      `text-anchor="end" font-family="sans-serif" font-size="${fontSize}" ` +
      `fill="#000" fill-opacity="${MARK_OPACITY}">${escapeXml(input.reference)}</text>` +
      '</svg>',
  );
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
export async function markPage(input: MarkPageInput): Promise<Uint8Array> {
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

  const marked = await source
    .composite([
      {
        input: markOverlay({
          widthPx: width,
          heightPx: height,
          reference: input.reference,
        }),
        top: 0,
        left: 0,
      },
    ])
    .webp({ quality: 82 })
    .toBuffer();

  return new Uint8Array(marked);
}
