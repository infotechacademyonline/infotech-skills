/**
 * pdf-text.ts
 * Counts how often a piece of text is DRAWN in a PDF. Tests only.
 *
 * Why this is not a substring search
 * ----------------------------------
 * Two facts about pdf-lib's output, both measured rather than assumed:
 * text that is shown on a page is written as an UPPERCASE HEX string,
 * and the content streams are Flate-compressed. So looking for
 * "Licensed to" in the file finds nothing, in a document that says it on
 * every page.
 *
 * This inflates every stream it can and looks for the hex form. It is
 * not a PDF text extractor - it cannot tell you what a page says - but
 * it answers the one question the stamping tests ask: how many times did
 * we draw this?
 */
import { inflateSync } from 'node:zlib';

export function drawnTextCount(bytes: Uint8Array, needle: string): number {
  const buf = Buffer.from(bytes);
  let inflated = '';

  for (let at = 0; ; ) {
    const start = buf.indexOf('stream', at);
    if (start === -1) break;

    const end = buf.indexOf('endstream', start);
    if (end === -1) break;

    let from = start + 'stream'.length;
    while (buf[from] === 0x0d || buf[from] === 0x0a) from += 1;

    try {
      inflated += inflateSync(buf.subarray(from, end)).toString('latin1');
    } catch {
      /* Not every stream is Flate-encoded; those cannot hold drawn text
         we put there. */
    }

    at = end + 'endstream'.length;
  }

  const hex = Buffer.from(needle, 'latin1').toString('hex');
  return inflated.toLowerCase().split(hex).length - 1;
}
