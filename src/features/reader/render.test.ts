/**
 * render.test.ts
 * Proving the pictures are of the right pages, the right way up.
 *
 * Every PDF here is built in the test rather than read from disk, for the
 * reason 4.3 learned the hard way: a stub fixture that is a PDF only by its
 * first eight bytes passes everything until something has to parse it.
 */
import { degrees, PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import {
  PAGE_IMAGE_WIDTHS,
  RenderError,
  type RenderedPage,
  renderPages,
} from './render';

/** A4 portrait, in PDF points. */
const A4: [number, number] = [595, 842];

async function aPdf(
  pages: { size?: [number, number]; rotate?: number; text: string }[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const spec of pages) {
    const size = spec.size ?? A4;
    const page = doc.addPage(size);

    if (spec.rotate) {
      page.setRotation(degrees(spec.rotate));
    }

    page.drawText(spec.text, {
      x: 40,
      y: size[1] - 80,
      size: 18,
      font,
      color: rgb(0, 0, 0),
      rotate: degrees(spec.rotate ?? 0),
    });
  }

  return doc.save();
}

/**
 * Tiny widths, because none of these tests are about resolution.
 *
 * They assert geometry, page numbering, encoding and text. Rendering at
 * the real 1,200 and 2,400 pixels made this file ~25 seconds of CPU and
 * occasionally stopped vitest from starting workers at all. The one test
 * that cares about the real widths asks for them explicitly.
 */
const SMALL = { reading: 120, zoom: 240 };

async function allPages(
  source: Uint8Array,
  widths: Record<string, number> = SMALL,
): Promise<RenderedPage[]> {
  const pages: RenderedPage[] = [];

  for await (const page of renderPages(source, { widths })) {
    pages.push(page);
  }

  return pages;
}

/**
 * Is this actually a WebP file?
 *
 * A WebP is a RIFF container: bytes 0-3 'RIFF', bytes 8-11 'WEBP'. Checking
 * the bytes rather than trusting the encoder is the same discipline as 4.3:
 * the question is what the customer receives, not what we asked for.
 */
function isWebp(bytes: Uint8Array): boolean {
  const tag = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));

  return tag(0) === 'RIFF' && tag(8) === 'WEBP';
}

describe('turning a workbook into pictures', () => {
  it('yields one page per page, numbered as a reader counts', async () => {
    const pages = await allPages(
      await aPdf([{ text: 'First' }, { text: 'Second' }, { text: 'Third' }]),
    );

    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2, 3]);
  }, 60_000);

  it('produces both sizes, and the zoom one is sharper', async () => {
    const [page] = await allPages(
      await aPdf([{ text: 'Only' }]),
      PAGE_IMAGE_WIDTHS,
    );

    const reading = page?.images.find((i) => i.size === 'reading');
    const zoom = page?.images.find((i) => i.size === 'zoom');

    expect(reading?.widthPx).toBe(PAGE_IMAGE_WIDTHS.reading);
    expect(zoom?.widthPx).toBe(PAGE_IMAGE_WIDTHS.zoom);
    /* Sharper means more pixels for the same paper, not a bigger page. */
    expect(zoom?.widthPx).toBeGreaterThan(reading?.widthPx ?? 0);
  }, 60_000);

  it('really emits WebP, not a PNG with a hopeful name', async () => {
    const [page] = await allPages(await aPdf([{ text: 'Only' }]));

    for (const image of page?.images ?? []) {
      expect(isWebp(image.bytes)).toBe(true);
    }

    expect(page?.images).toHaveLength(2);
  }, 60_000);

  it('paints the paper white instead of leaving it see-through', async () => {
    const [page] = await allPages(await aPdf([{ text: 'Only' }]));
    const image = page?.images[0];

    const bytes = Buffer.from(image?.bytes ?? []);
    const metadata = await sharp(bytes).metadata();
    const { data } = await sharp(bytes)
      .raw()
      .toBuffer({ resolveWithObject: true });

    /*
     * A PDF page has no background of its own, so an unpainted canvas is
     * transparent and WebP preserves that. The reader's own background
     * would show through the paper - subtle enough to survive review and
     * obvious the moment somebody uses dark mode.
     *
     * `hasAlpha` is the assertion that matters, and it took a surviving
     * mutation to learn why: removing the white fill still left the top
     * corner reading 255,255,255, because the RGB under a fully
     * transparent pixel is arbitrary and happened to be white. The colour
     * proved nothing. Whether the image carries transparency at all is
     * the actual question.
     */
    expect(metadata.hasAlpha).toBe(false);

    /*
     * Near-white, not exactly white. WebP is lossy, so the corner pixel
     * comes back as 254 at small sizes and 255 at large ones - the exact
     * figure was never the property being tested, it just happened to
     * hold while these tests rendered at 1,200 pixels. What matters is
     * that the paper is opaque and light.
     */
    for (const channel of [data[0], data[1], data[2]]) {
      expect(channel).toBeGreaterThanOrEqual(250);
    }
  }, 60_000);

  it('actually draws the words, not just a blank sheet', async () => {
    const [page] = await allPages(
      await aPdf([{ text: 'Incident response and containment' }]),
    );

    const image = page?.images.find((i) => i.size === 'reading');
    const { data, info } = await sharp(Buffer.from(image?.bytes ?? []))
      .raw()
      .toBuffer({ resolveWithObject: true });

    let dark = 0;
    for (let at = 0; at < data.length; at += info.channels) {
      if ((data[at] ?? 255) < 128) {
        dark += 1;
      }
    }

    /*
     * The scariest failure this module has is a page that renders blank:
     * nothing throws, the WebP is valid, the text extraction still works
     * (it reads the file, not the picture), and every other test here
     * passes. The first to notice would be a member looking at an empty
     * sheet they paid for.
     *
     * A PDF can ask for Helvetica without carrying it, so whether glyphs
     * appear depends on the fonts pdf.js can reach. This is the test that
     * fails if that ever stops being true - on a CI runner, in a slim
     * container, after a version bump.
     */
    expect(dark).toBeGreaterThan(0);
  }, 60_000);

  it('finds its fonts instead of quietly substituting them', async () => {
    const warnings: string[] = [];
    const spy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
      warnings.push(String(args[0]));
    });

    try {
      await allPages(await aPdf([{ text: 'Incident response' }]));
    } finally {
      spy.mockRestore();
    }

    /*
     * This test exists because the previous version of the code failed
     * here and nothing noticed. `standardFontDataUrl` is named for a URL,
     * so it was given one - and in Node pdf.js reads it with fetch, which
     * refuses the file: scheme. pdf.js then warns, substitutes a fallback
     * face and renders anyway, so every other test in this file still
     * passed and the only evidence was a line on stderr in CI.
     *
     * A warning is a failure that nobody reads. Here it is an assertion.
     */
    expect(warnings.filter((w) => /font data/i.test(w))).toEqual([]);
  }, 60_000);

  it('keeps a landscape page landscape', async () => {
    const [page] = await allPages(
      await aPdf([{ size: [842, 595], text: 'Wide' }]),
    );

    expect(page?.widthPt).toBeGreaterThan(page?.heightPt ?? 0);

    for (const image of page?.images ?? []) {
      expect(image.widthPx).toBeGreaterThan(image.heightPx);
    }
  }, 60_000);

  it('turns a rotated page the right way up', async () => {
    /*
     * The 4.3 problem, and here it costs nothing. A landscape page carrying
     * /Rotate 90 is DISPLAYED portrait, and a reader must receive it as the
     * author meant it to be read - not as the bytes happen to store it.
     * pdf.js applies the rotation in its viewport, so the only thing this
     * test has to prove is that we used the viewport and not the raw size.
     */
    const [page] = await allPages(
      await aPdf([{ size: [842, 595], rotate: 90, text: 'Turned' }]),
    );

    expect(page?.heightPt).toBeGreaterThan(page?.widthPt ?? 0);

    for (const image of page?.images ?? []) {
      expect(image.heightPx).toBeGreaterThan(image.widthPx);
    }
  }, 60_000);

  it('pulls the words off each page, separately', async () => {
    const pages = await allPages(
      await aPdf([
        { text: 'Incident response begins' },
        { text: 'Containment comes later' },
      ]),
    );

    expect(pages[0]?.text).toContain('Incident response begins');
    expect(pages[1]?.text).toContain('Containment comes later');
    /* Page 1's words must not leak into page 2, or search sends readers
       to the wrong page - the one failure a reader cannot work around. */
    expect(pages[1]?.text).not.toContain('Incident');
  }, 60_000);

  it('does not render the whole workbook to hand over the first page', async () => {
    const source = await aPdf([
      { text: 'One' },
      { text: 'Two' },
      { text: 'Three' },
    ]);

    const pages = renderPages(source);
    const first = await pages.next();
    await pages.return(undefined as never);

    /*
     * The generator is the memory design, so it is worth a test. A caller
     * that wants page 1 pays for page 1; an implementation that built an
     * array first would have rendered all three before returning any.
     */
    expect(first.value?.pageNumber).toBe(1);
    expect(first.done).toBe(false);
  }, 60_000);
});

describe('files that will not render', () => {
  it('refuses something that is not a PDF at all', async () => {
    const notAPdf = new TextEncoder().encode('this is a text file');

    await expect(allPages(notAPdf)).rejects.toMatchObject({
      name: 'RenderError',
      code: 'unreadable-source',
    });
  });

  it('refuses a PDF with no pages rather than publishing nothing', async () => {
    /*
     * Hand-written, because pdf-lib cannot make one: a document saved with
     * no pages reloads with one. 4.3 found that out too.
     */
    const pageless = Buffer.from(
      '%PDF-1.7\n' +
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
        '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n' +
        'trailer\n<< /Size 3 /Root 1 0 R >>\n%%EOF\n',
      'latin1',
    );

    await expect(allPages(pageless)).rejects.toBeInstanceOf(RenderError);
  });
});
