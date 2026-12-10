/**
 * content-types.ts
 * Which file kinds this store will publish, and what to call them.
 * Called by: the versions service, the upload CLI, the admin panel later.
 *
 * An allowlist, never a lookup with a fallback. The difference matters more
 * than it looks:
 *
 *   allowlist   an unknown extension is REFUSED
 *   fallback    an unknown extension becomes application/octet-stream
 *
 * The second sounds safe and is how a `.html` file ends up in a bucket we
 * serve back to customers. A download of attacker-authored HTML from our own
 * domain is a cross-site scripting hole with extra steps, and `octet-stream`
 * does not prevent a browser from sniffing it.
 *
 * So the question this file answers is not "what MIME type is this file" but
 * "is this a kind of file we are in the business of selling".
 */

/**
 * Extension to content type.
 *
 * Deliberately short. Every entry is a thing the store actually sells, and
 * adding one should take a moment's thought about what a browser does with
 * it rather than a reflex.
 */
const PUBLISHABLE = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
} as const;

export type PublishableExtension = keyof typeof PUBLISHABLE;

/** Every extension this store will publish. For error messages and tests. */
export const PUBLISHABLE_EXTENSIONS = Object.keys(
  PUBLISHABLE,
) as PublishableExtension[];

/**
 * Normalise what somebody typed into an extension we recognise, or nothing.
 *
 * Takes a filename or a bare extension, with or without a dot, in any case:
 * `Workbook.PDF`, `.pdf` and `pdf` all arrive here from different callers
 * and all mean the same thing.
 *
 * `Object.hasOwn` rather than a plain lookup, and this is the same trap the
 * order lifecycle and the access ranking guard against: `PUBLISHABLE['toString']`
 * is an inherited FUNCTION, not undefined, so a naive `?? null` would sail
 * past the fallback and return something that is not a content type at all.
 */
export function publishableContentType(nameOrExtension: string): {
  extension: PublishableExtension;
  contentType: string;
} | null {
  const last = nameOrExtension.split('.').pop() ?? '';
  const extension = last.trim().toLowerCase();

  if (extension === '' || !Object.hasOwn(PUBLISHABLE, extension)) return null;

  return {
    extension: extension as PublishableExtension,
    contentType: PUBLISHABLE[extension as PublishableExtension],
  };
}

/**
 * Does this look like the file type it claims to be?
 *
 * A cheap magic-number check, and worth being clear about what it is for.
 * It does NOT make an upload safe - a valid PDF can still contain anything -
 * and it is not a substitute for the allowlist above. What it catches is the
 * ordinary mistake: a file saved as `.pdf` that is actually a Word document,
 * an HTML error page a download tool wrote over it, or an empty file from a
 * transfer that failed halfway.
 *
 * Those reach a customer as "my download is corrupt", days later, with no
 * way to tell when it broke. One `if` at publish time is cheaper.
 */
export function looksLikeContentType(
  bytes: Uint8Array,
  extension: PublishableExtension,
): boolean {
  if (extension === 'pdf') {
    /* %PDF- , which the specification requires at byte zero. */
    return (
      bytes.length > 4 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }

  /* An EPUB is a ZIP, so the ZIP local-file-header signature: PK\x03\x04. */
  return (
    bytes.length > 3 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}
