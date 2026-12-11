/**
 * stamp.test.ts
 * The buyer's stamp: geometry, encoding, and what survives a crop.
 *
 * Every PDF here is BUILT IN THE TEST. No fixture file on disk, which
 * means a test can say "a three-page landscape document" in one line and
 * the reader can see exactly what is being stamped.
 *
 * The central assertion counts occurrences of the footer text and
 * compares it to the page count. "A footer somewhere" is easy and almost
 * useless - the point of the feature is that deleting the stamped page
 * is not a way to launder a copy.
 */
import { degrees, PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { drawnTextCount } from '../../../tests/support/pdf-text';
import { footerPlacement, StampError, stampPdf, toDrawableText } from './stamp';

const DETAILS = {
  licensedTo: 'Jane Doe',
  email: 'jane@example.test',
  reference: 'ISK-4F2A9C01',
  issuedAt: new Date('2026-11-26T12:00:00Z'),
};

async function aPdf(
  options: {
    pages?: { width: number; height: number; rotate?: number }[];
  } = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const pages = options.pages ?? [{ width: 595, height: 842 }];

  for (const spec of pages) {
    const page = pdf.addPage([spec.width, spec.height]);
    if (spec.rotate !== undefined) page.setRotation(degrees(spec.rotate));
  }

  return pdf.save();
}

describe('footerPlacement', () => {
  const size = { width: 600, height: 800 };

  it('puts an unrotated page in its bottom-left corner', () => {
    expect(footerPlacement(size, 0, 24)).toEqual({ x: 24, y: 24, rotate: 0 });
  });

  it('turns the text to match each quarter turn', () => {
    expect(footerPlacement(size, 90, 24)).toEqual({
      x: 576,
      y: 24,
      rotate: 90,
    });
    expect(footerPlacement(size, 180, 24)).toEqual({
      x: 576,
      y: 776,
      rotate: 180,
    });
    expect(footerPlacement(size, 270, 24)).toEqual({
      x: 24,
      y: 776,
      rotate: 270,
    });
  });

  it('treats 360 as 0 and -90 as 270, because /Rotate may be either', () => {
    expect(footerPlacement(size, 360, 24)).toEqual(
      footerPlacement(size, 0, 24),
    );
    expect(footerPlacement(size, -90, 24)).toEqual(
      footerPlacement(size, 270, 24),
    );
  });

  it('rounds a malformed /Rotate instead of refusing the download', () => {
    expect(footerPlacement(size, 47, 24)).toEqual(
      footerPlacement(size, 90, 24),
    );
  });

  it('reads the height from the page, so landscape is not a special case', () => {
    const landscape = footerPlacement({ width: 842, height: 595 }, 180, 24);

    /* The bug this guards: a stamper that assumes A4 portrait puts the
       180-degree footer at y = 818 and off the page. */
    expect(landscape).toEqual({ x: 818, y: 571, rotate: 180 });
  });
});

describe('toDrawableText', () => {
  it('leaves accented Latin alone, which Helvetica can encode', () => {
    expect(toDrawableText('José Müller · jose@x.test')).toBe(
      'José Müller · jose@x.test',
    );
  });

  it('replaces what the standard fonts cannot draw', () => {
    expect(toDrawableText('李明')).toBe('??');
  });
});

describe('stampPdf', () => {
  it('writes the footer on every page, not just the first', async () => {
    const source = await aPdf({
      pages: [
        { width: 595, height: 842 },
        { width: 595, height: 842 },
        { width: 595, height: 842 },
      ],
    });

    const stamped = await stampPdf(source, DETAILS);

    expect(drawnTextCount(stamped, 'Licensed to Jane Doe')).toBe(3);
  });

  it('keeps the page count and sizes it was given', async () => {
    const source = await aPdf({
      pages: [
        { width: 842, height: 595 },
        { width: 595, height: 842, rotate: 90 },
      ],
    });

    const reloaded = await PDFDocument.load(await stampPdf(source, DETAILS));
    const pages = reloaded.getPages();

    expect(pages).toHaveLength(2);
    expect(pages[0]?.getSize()).toEqual({ width: 842, height: 595 });
    expect(pages[1]?.getRotation().angle).toBe(90);
  });

  it('hides the reference in the metadata, which survives a crop', async () => {
    const reloaded = await PDFDocument.load(
      await stampPdf(await aPdf(), DETAILS),
    );

    expect(reloaded.getSubject()).toContain('ISK-4F2A9C01');
    /*
     * Both fields, both facts. An earlier version of this test checked
     * the reference in the Subject and the email in the Keywords, and a
     * mutation that deleted the reference from the Keywords passed every
     * test - the gap only showed when each field was asserted to carry
     * what it is supposed to carry.
     */
    expect(reloaded.getKeywords()).toContain('ISK-4F2A9C01');
    expect(reloaded.getKeywords()).toContain('jane@example.test');
  });

  it('refuses bytes that are not a PDF, naming it as our problem', async () => {
    const notAPdf = new TextEncoder().encode('<html>404 Not Found</html>');

    await expect(stampPdf(notAPdf, DETAILS)).rejects.toThrow(StampError);
    await expect(stampPdf(notAPdf, DETAILS)).rejects.toMatchObject({
      code: 'unreadable-source',
    });
  });

  it('refuses a PDF with no pages rather than returning one', async () => {
    /*
     * Written out by hand, because pdf-lib cannot produce one: a document
     * it saves with no pages comes back with a page when reloaded, as
     * does one with its only page removed - both measured. A PDF whose
     * page tree really is empty comes from some other producer, which is
     * exactly the case the guard is for.
     */
    const pageless = Buffer.from(
      '%PDF-1.7\n' +
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
        '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n' +
        'trailer\n<< /Size 3 /Root 1 0 R >>\n%%EOF\n',
      'latin1',
    );

    await expect(stampPdf(pageless, DETAILS)).rejects.toMatchObject({
      code: 'empty-source',
    });
  });

  it('does not throw on a name the standard fonts cannot encode', async () => {
    const stamped = await stampPdf(await aPdf(), {
      ...DETAILS,
      licensedTo: '李明',
    });

    /* The name is lost, the account is not. */
    expect(drawnTextCount(stamped, 'jane@example.test')).toBeGreaterThan(0);
  });

  it('produces identical bytes for identical input', async () => {
    const source = await aPdf();

    const first = await stampPdf(source, DETAILS);
    const second = await stampPdf(source, DETAILS);

    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });
});

describe('files that are PDFs only by their first eight bytes', () => {
  it('refuses a header with nothing behind it', async () => {
    /*
     * This exact string was a test fixture elsewhere in the codebase for
     * weeks. It passes a magic-number check, stores, and can be
     * redirected to - so nothing noticed it was not a PDF until stamping
     * had to parse one. pdf-lib LOADS it happily and throws later, on
     * getPages, which is why the guard cannot simply read a length.
     */
    const header = new TextEncoder().encode('%PDF-1.4\n% nothing\n%%EOF\n');

    await expect(stampPdf(header, DETAILS)).rejects.toMatchObject({
      code: 'unreadable-source',
    });
  });
});
