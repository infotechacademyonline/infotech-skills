/**
 * keys.ts
 * Where a workbook lives in the bucket, and what a safe key looks like.
 * Called by: the storage adapter, the admin upload path, the download route.
 *
 * Pure string functions, no AWS SDK, no network - so this is importable
 * anywhere and testable without a bucket. Same reasoning as `status.ts` in
 * orders and `access.ts` in entitlements: the rules that are easiest to get
 * wrong are the ones worth isolating from everything that makes a test slow.
 *
 * Why a key needs validating at all
 * ---------------------------------
 * An object key looks like a path and is not one. S3 has no directories: the
 * slashes are part of a single flat string, so `..` means nothing to S3 and
 * is not resolved away. That cuts both ways.
 *
 * It is NOT a traversal risk inside the bucket - `a/../b` is simply an object
 * literally called `a/../b`. The risk is everywhere else such a string goes:
 * a local filesystem cache, a `path.join` in a stamping job, a log line, a
 * URL. A key is also the one thing in this feature that can arrive from
 * outside - a seed file, an admin form, a column written years ago - so it is
 * checked at the boundary rather than trusted because it came from our own
 * database.
 */

/** S3's own limit: 1024 bytes of UTF-8, not 1024 characters. */
const MAX_KEY_BYTES = 1024;

/** The prefix every private workbook file lives under. */
export const WORKBOOK_PREFIX = 'workbooks';

/**
 * Is this a key we are willing to hand to the bucket?
 *
 * Deliberately strict. A key we reject is an upload somebody has to rename;
 * a key we accept wrongly is a string that behaves like a path in whichever
 * part of the system treats it as one.
 */
export function isSafeStorageKey(key: unknown): key is string {
  if (typeof key !== 'string' || key === '') return false;

  /*
   * Byte length, because a key of emoji is three to four bytes each.
   * TextEncoder rather than Buffer: this file is importable in a browser
   * bundle and Buffer is Node's, not the platform's.
   */
  if (new TextEncoder().encode(key).length > MAX_KEY_BYTES) return false;

  /* Leading slash would make the key look absolute to anything that joins it. */
  if (key.startsWith('/')) return false;

  /* Trailing slash is S3's own convention for a folder placeholder. */
  if (key.endsWith('/')) return false;

  /* Backslash is a separator on Windows, where the stamping job may run. */
  if (key.includes('\\')) return false;

  /*
   * Control characters, including NUL. A NUL truncates the string in any C
   * library it reaches, so `safe.pdf\0../../etc/passwd` passes a suffix
   * check and then becomes something else entirely one layer down.
   */
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
  if (/[\u0000-\u001f\u007f]/.test(key)) return false;

  const segments = key.split('/');

  /* `//` makes an empty segment, which different S3 tools disagree about. */
  if (segments.some((segment) => segment === '')) return false;

  /* The two that mean something to a filesystem and nothing to S3. */
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return false;
  }

  return true;
}

/**
 * The key for one release of one product's file.
 *
 * Built from ids rather than from the title, and that is a decision rather
 * than laziness. A title changes - typos get fixed, a workbook gets renamed -
 * and a key built from one would mean either rewriting objects on every
 * rename or carrying a key that contradicts the row it belongs to. Ids never
 * change, so the key is stable for the life of the file.
 *
 * The extension is kept because some tooling, including parts of AWS, decides
 * content type from it when nothing else says.
 */
export function workbookKey(input: {
  productId: string;
  versionId: string;
  extension: string;
}): string {
  const extension = input.extension.replace(/^\.+/, '').toLowerCase();

  if (!/^[a-z0-9]{1,8}$/.test(extension)) {
    throw new Error(
      `"${input.extension}" is not an extension this store stores. ` +
        'Expected something like pdf or epub.',
    );
  }

  const key = `${WORKBOOK_PREFIX}/${input.productId}/${input.versionId}/file.${extension}`;

  if (!isSafeStorageKey(key)) {
    /*
     * Reachable only if an id itself is malformed - a slash or a control
     * character inside what should be a uuid. Thrown rather than returned,
     * because a caller cannot do anything useful with a bad key and the
     * alternative is writing an object nobody can find again.
     */
    throw new Error('Refusing to build a storage key from these ids.');
  }

  return key;
}

/**
 * A filename safe to put in a `Content-Disposition` header.
 *
 * This is header construction, not cosmetics. The header is
 * `attachment; filename="..."`, so a quote in the name ends the quoted
 * string early and a CR or LF ends the HEADER - which is how a filename
 * becomes an injected response header. The name reaching here comes from a
 * product title somebody typed into an admin form, so it is exactly the
 * kind of string that eventually contains a quote.
 *
 * Everything outside a small allowed set becomes a hyphen. The result is
 * sometimes uglier than the title and is always a filename.
 */
export function safeDownloadFilename(name: string, extension: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ._-]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .trim()
    .slice(0, 80)
    /* A leading dot hides the file on Unix; a trailing one confuses Windows. */
    .replace(/^[.\s-]+|[.\s-]+$/g, '');

  const clean = base === '' ? 'workbook' : base;
  const ext = extension.replace(/^\.+/, '').toLowerCase();

  return /^[a-z0-9]{1,8}$/.test(ext) ? `${clean}.${ext}` : clean;
}
