/**
 * stamp.ts
 * Writes a buyer's identity into a PDF. Pure: bytes in, bytes out.
 * Called by: the downloads service, when a stamped copy does not yet exist.
 *
 * Blueprint section 12: a footer on every page, a faint diagonal mark on
 * the cover, and the order reference hidden in the document metadata.
 *
 * What this is FOR, and what it cannot do
 * ---------------------------------------
 * It cannot stop copying. Anyone can screenshot a page or photograph a
 * screen, and a determined person can strip a footer. The goal is narrower
 * and achievable: make casual sharing feel personal, and make a leaked
 * copy traceable to one account. Payhip's stamper exists for the same
 * reason and does the same thing.
 *
 * So the footer is on EVERY page, not the first. A single stamped page is
 * removed by deleting one page; forty are not worth the afternoon.
 *
 * Pure, and deliberately so: no storage, no database, no clock. Every
 * input arrives as an argument, which is what lets the whole of it be
 * tested in milliseconds against PDFs built in the test itself.
 */
import 'server-only';

import {
  degrees,
  PDFDocument,
  type PDFFont,
  type PDFPage,
  rgb,
  StandardFonts,
} from '@cantoo/pdf-lib';

export interface StampDetails {
  /** The buyer's name, as they gave it. */
  licensedTo: string;
  email: string;
  /** The account's quotable reference for support: "ISK-4F2A9C01".
   *  Not an order number - see `accountReference` for why. */
  reference: string;
  /** When the copy was made. Passed in, never read from the clock. */
  issuedAt: Date;
}

export class StampError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'StampError';
    this.code = code;
  }
}

/* Small enough to stay out of the way, large enough to read. */
const FOOTER_SIZE = 7;
const FOOTER_MARGIN = 24;
const FOOTER_GREY = rgb(0.55, 0.55, 0.55);

const COVER_MARK_SIZE = 28;
const COVER_MARK_OPACITY = 0.07;

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Where the footer goes, given the page box and its /Rotate entry.
 *
 * Exported because it is the one piece of real geometry here, and a
 * rendering check is slow and subjective while this is neither.
 *
 * Two different things are easy to confuse. A LANDSCAPE page is simply
 * wider than it is tall, with no rotation at all; it needs nothing
 * special, because the width and height are read from the page rather
 * than assumed. (This is the bug the blueprint warns about: Payhip's
 * stamper handles only portrait, which is what hardcoding a height does.)
 *
 * A ROTATED page is different: /Rotate says "display me turned clockwise
 * by this much", so content drawn at the bottom of the page box appears
 * up the side of the screen. The four cases below map the displayed
 * bottom-left corner back into page coordinates, and turn the text to
 * match. Derived by mapping the corners, then checked by eye on a real
 * rendered file - see the tests.
 */
export function footerPlacement(
  size: { width: number; height: number },
  rotationDegrees: number,
  margin = FOOTER_MARGIN,
): { x: number; y: number; rotate: number } {
  const { width, height } = size;

  /* Normalise: /Rotate may be negative or above 360, and must be a
     multiple of 90 by the PDF spec. Anything else is rounded to the
     nearest quarter turn rather than throwing - a malformed /Rotate is
     not a reason to deny somebody the workbook they bought. */
  const turns = ((Math.round(rotationDegrees / 90) % 4) + 4) % 4;

  switch (turns) {
    case 1:
      return { x: width - margin, y: margin, rotate: 90 };
    case 2:
      return { x: width - margin, y: height - margin, rotate: 180 };
    case 3:
      return { x: margin, y: height - margin, rotate: 270 };
    default:
      return { x: margin, y: margin, rotate: 0 };
  }
}

/**
 * Text the standard fonts can actually draw.
 *
 * Helvetica is a standard PDF font, which means WinAnsi encoding and no
 * embedded font file - a stamp that adds bytes to every page of a 60 MB
 * workbook is a cost worth avoiding. The price is that it cannot encode
 * a name like 李明, and pdf-lib THROWS rather than dropping the
 * character.
 *
 * A throw here would mean a paying customer whose name is not Latin
 * cannot download the thing they bought. That is much worse than an
 * imperfect footer, so unencodable characters become '?' and the email
 * - always ASCII - still identifies the account. Embedding a font with
 * wider coverage is the real fix and belongs with the admin panel, where
 * somebody can choose it per product.
 */
export function toDrawableText(value: string): string {
  return value.replace(
    /[^\u0020-\u007E\u00A0-\u00FF\u2018\u2019\u201C\u201D]/gu,
    '?',
  );
}

function drawFooter(page: PDFPage, font: PDFFont, text: string): void {
  const placement = footerPlacement(page.getSize(), page.getRotation().angle);

  page.drawText(text, {
    x: placement.x,
    y: placement.y,
    size: FOOTER_SIZE,
    font,
    color: FOOTER_GREY,
    rotate: degrees(placement.rotate),
  });
}

function drawCoverMark(page: PDFPage, font: PDFFont, text: string): void {
  const { width, height } = page.getSize();

  /*
   * The centre of the page box is the centre however the page is
   * rotated, so this one does not need the four-case treatment. 45
   * degrees off the page's own rotation keeps it diagonal on screen.
   */
  page.drawText(text, {
    x: width * 0.18,
    y: height * 0.42,
    size: COVER_MARK_SIZE,
    font,
    color: FOOTER_GREY,
    opacity: COVER_MARK_OPACITY,
    rotate: degrees(page.getRotation().angle + 45),
  });
}

/**
 * A copy of `source` carrying `details`. The original is not modified.
 */
export async function stampPdf(
  source: Uint8Array,
  details: StampDetails,
): Promise<Uint8Array> {
  let pdf: PDFDocument;

  try {
    pdf = await PDFDocument.load(source, { updateMetadata: false });
  } catch (cause) {
    /*
     * A parse failure is OUR problem, not the customer's: it means the
     * bucket holds something that is not the PDF we published. Named so
     * the download route can say "not available" to them and shout about
     * it in the log for us.
     */
    throw new StampError(
      'unreadable-source',
      `The stored file could not be read as a PDF: ${(cause as Error).message}`,
    );
  }

  /*
   * `getPages` THROWS on a file that loaded but has no page tree - it is
   * not the "return an empty list" it looks like. Found by an
   * integration test whose fixture was `%PDF-1.4\n%%EOF`: enough to pass
   * a magic-number check, and enough to store and redirect to, which is
   * why nothing noticed until something had to parse it.
   */
  let pages: PDFPage[];

  try {
    pages = pdf.getPages();
  } catch (cause) {
    throw new StampError(
      'unreadable-source',
      `The stored file has no readable page tree: ${(cause as Error).message}`,
    );
  }

  if (pages.length === 0) {
    throw new StampError('empty-source', 'The stored PDF has no pages.');
  }

  const font = await pdf.embedFont(StandardFonts.Helvetica);

  const footer = toDrawableText(
    `Licensed to ${details.licensedTo} · ${details.email} · ` +
      `Ref ${details.reference} · ${dateFormatter.format(details.issuedAt)}`,
  );

  for (const page of pages) {
    drawFooter(page, font, footer);
  }

  const cover = pages[0];
  if (cover) {
    drawCoverMark(cover, font, toDrawableText(details.email));
  }

  /*
   * Metadata, which survives the footer being cropped off. Not a secret -
   * anyone can read it - and not meant to be: it is there so that a copy
   * found in the wild can be traced in one step.
   */
  pdf.setSubject(
    toDrawableText(
      `Licensed to ${details.licensedTo} (${details.email}) · Ref ${details.reference}`,
    ),
  );
  pdf.setKeywords([details.reference, details.email]);

  /*
   * Set explicitly rather than left to default, so that stamping the same
   * bytes with the same details twice produces the same file. A stamp
   * that differs on every run cannot be compared, cached by checksum, or
   * tested by equality.
   */
  pdf.setModificationDate(details.issuedAt);

  return pdf.save();
}
