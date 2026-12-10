/**
 * placeholder-pdf.ts
 * A real, valid, one-page PDF built from nothing.
 * Called by: scripts/publish-workbook.ts, for development only.
 *
 * Why not a text file named `.pdf`: the publishing path checks the first
 * four bytes precisely so that a mislabelled file cannot reach a customer,
 * and the point of a placeholder is to exercise the WHOLE path - magic
 * number, checksum, bucket, signed URL, a browser actually opening the
 * thing. A fake would stop at the first check and prove nothing past it.
 *
 * Why not a PDF library: this writes about twenty lines of a format that is
 * fifty lines of specification for the subset involved, and a dependency
 * that exists only for development fixtures is a dependency in every
 * `pnpm install`, every audit and every lockfile conflict.
 *
 * The fiddly part of a PDF by hand is the cross-reference table, which is a
 * list of BYTE OFFSETS of each object. They are computed below rather than
 * guessed, because a wrong offset produces a file some readers open and
 * others refuse - the worst kind of broken.
 */

/** Escape the three characters that mean something inside a PDF string. */
function pdfString(value: string): string {
  return value.replace(/[\\()]/g, (character) => `\\${character}`);
}

export function makePlaceholderPdf(input: {
  title: string;
  version: string;
}): Uint8Array {
  const lines = [
    `Placeholder: ${input.title}`,
    `Version ${input.version}`,
    'Generated for development. Not for sale.',
  ];

  /* A text object per line, 24 points apart, starting near the top. */
  const content = `BT /F1 16 Tf 72 760 Td 24 TL ${lines
    .map((line, index) => `${index === 0 ? '' : 'T* '}(${pdfString(line)}) Tj`)
    .join(' ')} ET\n`;

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
  ];

  const header = '%PDF-1.4\n';

  /*
   * Offsets are measured in BYTES, which is why this builds the body as a
   * string and measures with TextEncoder rather than using string length.
   * Every character here happens to be ASCII today, but a product title in
   * a future placeholder will not be, and a one-byte error in the xref is
   * a file that opens in one reader and fails in another.
   */
  const encoder = new TextEncoder();
  const offsets: number[] = [];
  let body = '';

  objects.forEach((object, index) => {
    offsets.push(encoder.encode(header + body).length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const startxref = encoder.encode(header + body).length;

  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    /* The free-list head: offset 0, generation 65535, always first. */
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(startxref),
    '%%EOF\n',
  ].join('\n');

  return encoder.encode(header + body + xref);
}
