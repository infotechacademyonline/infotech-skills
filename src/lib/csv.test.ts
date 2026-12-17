/**
 * csv.test.ts
 * The two ways a CSV export goes wrong.
 */
import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';

describe('csvCell', () => {
  it('leaves an ordinary value alone', () => {
    expect(csvCell('Marcus Reed')).toBe('Marcus Reed');
    expect(csvCell(1900)).toBe('1900');
  });

  it('quotes a value holding a comma', () => {
    /* Unquoted, this one value becomes two columns and every field
       after it on the row shifts left. */
    expect(csvCell('Reed, Marcus')).toBe('"Reed, Marcus"');
  });

  it('doubles the quotes inside a quoted value', () => {
    expect(csvCell('say "hello"')).toBe('"say ""hello"""');
  });

  it('quotes a value holding a newline', () => {
    expect(csvCell('line one\nline two')).toBe('"line one\nline two"');
  });

  /**
   * The apostrophe may sit inside CSV quotes.
   *
   * A value like =HYPERLINK("x","y") trips BOTH rules: it is a formula
   * and it contains quotes and a comma, so the cell is `"'=HYPERLINK…"`.
   * Asserting on the raw first character would therefore fail on
   * perfectly correct output, which is what the first draft of this
   * file did.
   */
  function defused(cell: string): boolean {
    const inner = cell.startsWith('"') ? cell.slice(1) : cell;
    return inner.startsWith("'");
  }

  it('defuses a formula, which is the one that matters', () => {
    /*
     * Excel, Sheets and LibreOffice all EXECUTE a cell starting with
     * these. Somebody who signs up with this as their name is running
     * code in the spreadsheet of whoever opens the export.
     */
    for (const attack of [
      '=1+1',
      '+1',
      '-1',
      '@SUM(A1)',
      '=HYPERLINK("http://evil.test","click")',
    ]) {
      expect(defused(csvCell(attack)), attack).toBe(true);
    }
  });

  it('defuses a tab or carriage return opener too', () => {
    /* Both are treated as leading whitespace by some spreadsheets,
       which then read the = that follows. */
    expect(defused(csvCell('\t=1+1'))).toBe(true);
    expect(defused(csvCell('\r=1+1'))).toBe(true);
  });

  it('does not mangle a negative number written as text', () => {
    /* A real cost of the rule above, stated rather than hidden: -5
       exports as '-5. It reads correctly in the cell and sorts as
       text, which is the trade for not executing formulas. */
    expect(csvCell('-5')).toBe("'-5");
  });

  it('renders an empty cell for null and undefined', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('writes a date as ISO, not as whatever the locale fancies', () => {
    const value = csvCell(new Date('2026-12-17T09:05:00.000Z'));

    expect(value).toBe('2026-12-17T09:05:00.000Z');
  });
});

describe('toCsv', () => {
  it('writes the header then the rows, CRLF between', () => {
    const file = toCsv(
      ['ref', 'total'],
      [
        ['ISK-1', 1900],
        ['ISK-2', 2900],
      ],
    );

    expect(file).toBe('ref,total\r\nISK-1,1900\r\nISK-2,2900');
  });

  it('writes a header-only file when there are no rows', () => {
    expect(toCsv(['ref'], [])).toBe('ref');
  });
});
