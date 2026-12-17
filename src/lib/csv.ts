/**
 * csv.ts
 * Turning rows into a CSV a spreadsheet will open without mangling.
 *
 * Small, and worth its own file, because two of the three rules here
 * are ones people rediscover by shipping a broken export.
 */

/**
 * Escape one cell.
 *
 * Two separate problems:
 *
 * 1. CSV quoting. A value holding a comma, a quote or a newline has to
 *    be wrapped in quotes with its own quotes doubled, or the row
 *    silently gains a column and every later field shifts.
 *
 * 2. Formula injection. A cell beginning = + - @ or a control character
 *    is executed as a formula by Excel, Sheets and LibreOffice when the
 *    file is opened. A customer who signs up as `=HYPERLINK(...)` is
 *    then running code in the spreadsheet of whoever opens the export.
 *    Prefixing a single quote makes it text; the leading quote is not
 *    shown by the spreadsheet.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';

  const raw = value instanceof Date ? value.toISOString() : String(value);
  const risky = /^[=+\-@\t\r]/.test(raw);
  const text = risky ? `'${raw}` : raw;

  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One row, already escaped, joined with commas. */
export function csvRow(values: unknown[]): string {
  return values.map(csvCell).join(',');
}

/**
 * A whole file: header, then rows, CRLF line endings.
 *
 * CRLF because RFC 4180 says so and because Excel on Windows is the
 * single most likely thing to open this.
 */
export function toCsv(header: string[], rows: unknown[][]): string {
  return [csvRow(header), ...rows.map(csvRow)].join('\r\n');
}
