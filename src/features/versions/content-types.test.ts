/**
 * content-types.test.ts
 * Which files this store will publish, and whether they are what they claim.
 */
import { describe, expect, it } from 'vitest';
import { looksLikeContentType, publishableContentType } from './content-types';

const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);
const htmlBytes = new TextEncoder().encode('<!DOCTYPE html><html>');

describe('publishableContentType', () => {
  it.each([
    ['TRACE.pdf', 'pdf', 'application/pdf'],
    ['TRACE.PDF', 'pdf', 'application/pdf'],
    ['pdf', 'pdf', 'application/pdf'],
    ['.pdf', 'pdf', 'application/pdf'],
    ['book.epub', 'epub', 'application/epub+zip'],
  ])('reads %s as %s', (name, extension, contentType) => {
    expect(publishableContentType(name)).toEqual({ extension, contentType });
  });

  it.each(['notes.html', 'script.js', 'report.docx', 'archive.zip', ''])(
    'refuses %o rather than falling back to octet-stream',
    (name) => {
      /*
       * The allowlist is the point. A fallback content type is how an
       * attacker-authored .html file ends up in a bucket we serve back from
       * our own domain, and octet-stream does not stop a browser sniffing.
       */
      expect(publishableContentType(name)).toBe(null);
    },
  );

  it('is not fooled by a name that matches an inherited property', () => {
    /*
     * The same prototype trap the order lifecycle and the access ranking
     * guard against: a plain lookup of 'toString' returns a FUNCTION, not
     * undefined, so `?? null` would sail past the fallback.
     */
    expect(publishableContentType('file.toString')).toBe(null);
    expect(publishableContentType('file.constructor')).toBe(null);
  });
});

describe('looksLikeContentType', () => {
  it('accepts a file that begins the way its kind must', () => {
    expect(looksLikeContentType(pdfBytes, 'pdf')).toBe(true);
    expect(looksLikeContentType(zipBytes, 'epub')).toBe(true);
  });

  it('catches the ordinary mistake, which is the point', () => {
    /* An HTML error page a download tool wrote over the real file. */
    expect(looksLikeContentType(htmlBytes, 'pdf')).toBe(false);
    /* A PDF renamed .epub, which is not a ZIP. */
    expect(looksLikeContentType(pdfBytes, 'epub')).toBe(false);
  });

  it('refuses a file too short to have a signature', () => {
    expect(looksLikeContentType(new Uint8Array([0x25, 0x50]), 'pdf')).toBe(
      false,
    );
    expect(looksLikeContentType(new Uint8Array(), 'pdf')).toBe(false);
  });
});
