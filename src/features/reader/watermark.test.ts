/**
 * watermark.test.ts
 * Does the member's code actually end up in the picture?
 *
 * This file exists because of what 4.5a taught: pdf.js could not load
 * its fonts, warned, substituted, carried on, and five green CI jobs
 * said nothing was wrong. The mark here is drawn by rendering SVG text,
 * which depends on the fonts the machine happens to have. On a host with
 * none, sharp composites an empty overlay and returns a perfectly valid
 * image of an unmarked page - no error, no warning, no mark, and a leak
 * that traces to nobody.
 *
 * So the assertion is not "it returned an image". It is "the pixels
 * changed, in the corner, by enough to see".
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { markOverlay, markPage } from './watermark';

const REFERENCE = 'ISK-9C3A17B4';

/** A blank white page, the width of a real reading-size render. */
async function blankPage(width = 1200, height = 1698): Promise<Uint8Array> {
  const bytes = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .webp({ quality: 82 })
    .toBuffer();

  return new Uint8Array(bytes);
}

/**
 * Pixels dark enough to see, in a box.
 *
 * A MEAN would not do. The mark covers about 1.3% of the corner, which
 * moves the average brightness by a hundredth - indistinguishable from
 * compression noise. Counting the dark pixels asks the question the
 * feature actually cares about: is there ink here?
 */
async function darkPixels(
  image: Uint8Array,
  box: { left: number; top: number; width: number; height: number },
): Promise<number> {
  const raw = await sharp(image).extract(box).greyscale().raw().toBuffer();

  let dark = 0;
  for (const value of raw) {
    if (value < 220) dark += 1;
  }
  return dark;
}

const CORNER = { left: 760, top: 1618, width: 420, height: 60 };

describe('burning the account code into a page', () => {
  it('puts ink on a blank page where there was none', async () => {
    const clean = await blankPage();
    const marked = await markPage({ bytes: clean, reference: REFERENCE });

    expect(await darkPixels(clean, CORNER)).toBe(0);

    /*
     * If the host has no fonts, this is 0 and the feature is silently
     * useless. That is the whole point of the test.
     */
    expect(await darkPixels(marked, CORNER)).toBeGreaterThan(100);
  }, 30_000);

  it('leaves the rest of the page alone', async () => {
    const marked = await markPage({
      bytes: await blankPage(),
      reference: REFERENCE,
    });

    /* The reading area, far from the mark. A watermark that scribbles
       over the words is not a watermark, it is damage. */
    expect(
      await darkPixels(marked, {
        left: 100,
        top: 200,
        width: 600,
        height: 400,
      }),
    ).toBe(0);
  }, 30_000);

  it('still produces a WebP the browser can show', async () => {
    const marked = await markPage({
      bytes: await blankPage(),
      reference: REFERENCE,
    });

    const meta = await sharp(marked).metadata();

    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1698);
  }, 30_000);

  it('asks the image how big it is, rather than being told', async () => {
    /* A different shape entirely - landscape, small. The mark must land
       on this page, not where a 1200x1698 page would have put it. */
    const marked = await markPage({
      bytes: await blankPage(800, 400),
      reference: REFERENCE,
    });

    expect(
      await darkPixels(marked, { left: 500, top: 340, width: 290, height: 55 }),
    ).toBeGreaterThan(50);
  }, 30_000);

  it('refuses an input that is not an image', async () => {
    await expect(
      markPage({ bytes: new Uint8Array([1, 2, 3]), reference: REFERENCE }),
    ).rejects.toThrow();
  });
});

describe('the overlay itself', () => {
  it('escapes the reference, so a mark cannot rewrite the document', () => {
    const svg = markOverlay({
      widthPx: 1200,
      heightPx: 1698,
      reference: '</text><script>bad()</script>',
    }).toString();

    /*
     * Today the reference is ours and always ISK-plus-hex. The escaping
     * is not for today - it is for the day somebody marks pages with a
     * member's name or email, which is exactly the kind of change made
     * without reading this file.
     */
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  it('scales the text with the page, so zoom is not microscopic', () => {
    const small = markOverlay({
      widthPx: 1200,
      heightPx: 1698,
      reference: REFERENCE,
    });
    const large = markOverlay({
      widthPx: 2400,
      heightPx: 3395,
      reference: REFERENCE,
    });

    const sizeOf = (svg: Buffer) =>
      Number(/font-size="(\d+)"/.exec(svg.toString())?.[1] ?? 0);

    expect(sizeOf(large)).toBe(sizeOf(small) * 2);
  });

  it('contains the reference it was given', () => {
    expect(
      markOverlay({
        widthPx: 1200,
        heightPx: 1698,
        reference: REFERENCE,
      }).toString(),
    ).toContain(REFERENCE);
  });
});
