/**
 * keys.test.ts
 * The key and filename rules, with no bucket anywhere near them.
 *
 * These are the cases that would be expensive to discover later: a key that
 * behaves like a path in the one component that joins it to a directory, and
 * a filename that ends a header early. Both are pure string logic, so both
 * are cheap to pin down here.
 */
import { describe, expect, it } from 'vitest';
import { isSafeStorageKey, safeDownloadFilename, workbookKey } from './keys';

describe('isSafeStorageKey', () => {
  it('accepts the keys this store actually builds', () => {
    expect(isSafeStorageKey('workbooks/01a2-prod/01a2-ver/file.pdf')).toBe(
      true,
    );
    expect(isSafeStorageKey('covers/excel-foundations.webp')).toBe(true);
  });

  it.each([
    ['an empty string', ''],
    ['a leading slash, which reads as absolute', '/workbooks/a/file.pdf'],
    ['a trailing slash, S3 folder convention', 'workbooks/a/'],
    ['a dot-dot segment', 'workbooks/../secrets/file.pdf'],
    ['a single-dot segment', 'workbooks/./file.pdf'],
    ['an empty segment from //', 'workbooks//file.pdf'],
    ['a backslash, a separator on Windows', 'workbooks\\a\\file.pdf'],
    ['a NUL, which truncates in C', 'workbooks/file.pdf\u0000.txt'],
    ['a newline, which ends a header', 'workbooks/file\n.pdf'],
  ])('rejects %s', (_label, key) => {
    expect(isSafeStorageKey(key)).toBe(false);
  });

  it('rejects a key over 1024 BYTES, not 1024 characters', () => {
    /*
     * The distinction is the test. 400 of these emoji are 400 characters
     * and 1600 bytes, so a length check in characters would accept a key
     * S3 refuses - and the refusal would arrive as a failed upload rather
     * than as a validation error.
     */
    expect(isSafeStorageKey(`workbooks/${'🔒'.repeat(400)}`)).toBe(false);
    expect(isSafeStorageKey(`workbooks/${'a'.repeat(900)}`)).toBe(true);
  });

  it('rejects things that are not strings at all', () => {
    expect(isSafeStorageKey(undefined)).toBe(false);
    expect(isSafeStorageKey(null)).toBe(false);
    expect(isSafeStorageKey(42)).toBe(false);
  });
});

describe('workbookKey', () => {
  it('builds a key from ids, so a rename never moves the object', () => {
    expect(
      workbookKey({
        productId: 'prod-1',
        versionId: 'ver-1',
        extension: 'pdf',
      }),
    ).toBe('workbooks/prod-1/ver-1/file.pdf');
  });

  it('accepts an extension with or without its dot, and lowercases it', () => {
    const key = workbookKey({
      productId: 'p',
      versionId: 'v',
      extension: '.PDF',
    });
    expect(key).toBe('workbooks/p/v/file.pdf');
  });

  it.each(['pdf exe', 'p/df', '', 'verylongextension', '../'])(
    'refuses the extension %o',
    (extension) => {
      expect(() =>
        workbookKey({ productId: 'p', versionId: 'v', extension }),
      ).toThrow();
    },
  );

  it('refuses to build a key from a malformed id', () => {
    expect(() =>
      workbookKey({
        productId: '../../etc',
        versionId: 'v',
        extension: 'pdf',
      }),
    ).toThrow(/Refusing to build/);
  });
});

describe('safeDownloadFilename', () => {
  it('keeps an ordinary title readable', () => {
    expect(safeDownloadFilename('TRACE Workbook v1.2', 'pdf')).toBe(
      'TRACE Workbook v1.2.pdf',
    );
  });

  /*
   * The security case, and the reason this function exists. The header is
   * `attachment; filename="..."`, so a quote closes the quoted string and a
   * CRLF ends the header - at which point a product title is writing
   * response headers.
   */
  it('strips the characters that would end the header', () => {
    const name = safeDownloadFilename(
      'evil"; filename="other.pdf\r\nX-Injected: yes',
      'pdf',
    );

    expect(name).not.toContain('"');
    expect(name).not.toContain('\r');
    expect(name).not.toContain('\n');
    expect(name).toMatch(/\.pdf$/);
  });

  it('never returns a name that starts with a dot or is empty', () => {
    /* A leading dot hides the file on Unix; an empty name saves nothing. */
    expect(safeDownloadFilename('...', 'pdf')).toBe('workbook.pdf');
    expect(safeDownloadFilename('', 'pdf')).toBe('workbook.pdf');
    expect(safeDownloadFilename('🔒🔒🔒', 'pdf')).toBe('workbook.pdf');
  });

  it('caps the length, because some filesystems do', () => {
    expect(safeDownloadFilename('a'.repeat(300), 'pdf').length).toBeLessThan(
      90,
    );
  });

  it('drops an extension it does not recognise rather than inventing one', () => {
    expect(safeDownloadFilename('notes', 'pdf exe')).toBe('notes');
  });
});
