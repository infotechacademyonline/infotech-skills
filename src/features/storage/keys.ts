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

/** Where per-buyer stamped copies live. Never the master. */
/** Where per-member page images live. See markedPageKey. */
export const MARKED_PREFIX = 'marked';

export const STAMPED_PREFIX = 'stamped';

/**
 * Where page images live. The blueprint's own layout:
 * `products/{productId}/versions/{versionId}/pages/`.
 *
 * A different prefix from `workbooks/` because these are a different kind
 * of thing with a different lifetime: derived, re-creatable from the
 * master, and safe to delete and rebuild. The master is not.
 */
export const PAGES_PREFIX = 'products';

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

/** The companion PDF for a release, kept beside the workbook master. */
export function answerSheetKey(input: {
  productId: string;
  versionId: string;
  extension?: string;
}): string {
  const extension = (input.extension ?? 'pdf')
    .replace(/^\.+/, '')
    .toLowerCase();
  if (extension !== 'pdf') {
    throw new Error('Answer sheets must be stored as PDF files.');
  }

  const key = `${WORKBOOK_PREFIX}/${input.productId}/${input.versionId}/answer-sheet.pdf`;
  if (!isSafeStorageKey(key)) {
    throw new Error('Refusing to build an answer-sheet storage key.');
  }
  return key;
}

/**
 * An extra file of a release: a lab file, a template, a bonus chapter.
 *
 * Keyed on the file's own id rather than on a name staff typed. A
 * release may carry several, two of them may be called the same thing,
 * and a label can be edited later - all three of which would collide or
 * go stale in a key built from the label.
 */
/**
 * A free bonus ebook.
 *
 * Deliberately NOT under a product's prefix. A bonus ebook belongs to
 * the library, not to any one workbook - several workbooks can give the
 * same one away, and filing it under whichever product happened to be
 * open when it was uploaded would make that relationship a lie, and
 * would strand the object if that workbook were ever deleted.
 */
export function bonusEbookKey(input: {
  ebookId: string;
  extension?: string;
}): string {
  const extension = (input.extension ?? 'pdf')
    .replace(/^\.+/, '')
    .toLowerCase();

  if (extension !== 'pdf') {
    throw new Error('Bonus ebooks must be stored as PDF files.');
  }

  return `bonuses/${input.ebookId}.pdf`;
}

export function versionExtraKey(input: {
  productId: string;
  versionId: string;
  fileId: string;
  extension?: string;
}): string {
  const extension = (input.extension ?? 'pdf')
    .replace(/^\.+/, '')
    .toLowerCase();

  if (extension !== 'pdf') {
    throw new Error('Extra files must be stored as PDF files.');
  }

  const key = `${WORKBOOK_PREFIX}/${input.productId}/${input.versionId}/extras/${input.fileId}.pdf`;

  if (!isSafeStorageKey(key)) {
    throw new Error('Refusing to build an extra-file storage key.');
  }

  return key;
}

/** Product-level public thumbnail master. */
export function thumbnailKey(input: {
  productId: string;
  extension: string;
}): string {
  const extension = input.extension.replace(/^\.+/, '').toLowerCase();
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(extension)) {
    throw new Error('Thumbnails must be JPG, PNG, or WebP images.');
  }

  const key = `thumbnails/${input.productId}.${extension}`;
  if (!isSafeStorageKey(key)) {
    throw new Error('Refusing to build a thumbnail storage key.');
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
/**
 * Where one person's stamped copy of one version lives.
 *
 * Keyed by USER, not by order item as the blueprint sketches, and the
 * reason is that not every entitlement has an order: a manual grant from
 * support has none, and a membership never will. The account is the one
 * thing every downloader has, and the account is also what the stamp
 * identifies - so this keys the file by the same thing the file names.
 *
 * The consequence worth knowing: somebody who buys, refunds and buys
 * again reuses their earlier stamped copy. It carries their name and
 * their reference, so it is still correct; it simply does not record
 * which of the two purchases paid for it.
 */
/**
 * One rendered page, at one size.
 *
 * Keyed by VERSION, not by member, because every reader of a version sees
 * the same picture - the per-member watermark is applied when the page is
 * served, not when it is rendered. Keying these by member would multiply
 * the rendering cost by the customer count, which is the whole thing this
 * design avoids.
 *
 * The page number is not padded. Padding would make `page-002` sort before
 * `page-010` in a bucket listing, which is nice for a human browsing S3 and
 * irrelevant to every reader of these keys, all of which ask for one page
 * by number. An unpadded number cannot be got wrong by disagreeing about
 * the width.
 */
export function pageImageKey(input: {
  productId: string;
  versionId: string;
  pageNumber: number;
  size: string;
  documentRole?: 'workbook' | 'answer_sheet';
}): string {
  if (!Number.isInteger(input.pageNumber) || input.pageNumber < 1) {
    throw new Error(
      `Page ${String(input.pageNumber)} is not a page number. Pages are ` +
        'counted from 1, as a reader counts them.',
    );
  }

  if (!/^[a-z]{1,16}$/.test(input.size)) {
    throw new Error(`"${input.size}" is not a page image size.`);
  }

  const roleSegment =
    input.documentRole === 'answer_sheet' ? '/answer-sheet' : '';
  const key =
    `${PAGES_PREFIX}/${input.productId}/versions/${input.versionId}` +
    `${roleSegment}/pages/${input.pageNumber}-${input.size}.webp`;

  if (!isSafeStorageKey(key)) {
    throw new Error('Built an unusable page image key.');
  }

  return key;
}

/**
 * One page of one version, marked for one member.
 *
 * Parallel to stampedCopyKey, and for the same reason: a derived copy
 * that belongs to one account and must never be served to another. Keyed
 * by user first so that everything made for one member sits under one
 * prefix - which is what makes "delete what we made for this account"
 * a prefix delete rather than a hunt.
 *
 * It reuses pageImageKey's rules for the page number and the size, so a
 * marked page and the clean page it came from can never disagree about
 * what is a legal page or a legal size.
 */
export function markedPageKey(input: {
  userId: string;
  versionId: string;
  pageNumber: number;
  size: string;
  documentRole?: 'workbook' | 'answer_sheet';
}): string {
  /* Validate exactly as the clean key does, then re-root it. */
  const tail = pageImageKey({
    productId: 'x',
    versionId: input.versionId,
    pageNumber: input.pageNumber,
    size: input.size,
    ...(input.documentRole ? { documentRole: input.documentRole } : {}),
  }).split('/versions/')[1];

  const key = `${MARKED_PREFIX}/${input.userId}/${tail}`;

  if (!isSafeStorageKey(key)) {
    throw new Error('A marked-page key built from these ids is not safe.');
  }

  return key;
}

export function stampedCopyKey(input: {
  userId: string;
  versionId: string;
  extension: string;
  documentRole?: 'workbook' | 'answer_sheet' | 'extra';
  /**
   * Which extra. A release may carry several, and without this they
   * would all stamp to one key - so the first extra somebody downloaded
   * would be handed back in place of every other.
   */
  fileId?: string;
}): string {
  const extension = input.extension.replace(/^\.+/, '').toLowerCase();

  if (!/^[a-z0-9]{1,8}$/.test(extension)) {
    throw new Error(
      `"${input.extension}" is not an extension this store stores.`,
    );
  }

  /*
   * The workbook keeps the bare key it has always had, so copies stamped
   * before any of this remain addressable.
   */
  const suffix =
    input.documentRole === 'answer_sheet'
      ? '-answer-sheet'
      : input.documentRole === 'extra' && input.fileId
        ? `-file-${input.fileId}`
        : '';
  const key = `${STAMPED_PREFIX}/${input.userId}/${input.versionId}${suffix}.${extension}`;

  if (!isSafeStorageKey(key)) {
    throw new Error('A stamped-copy key built from these ids is not safe.');
  }

  return key;
}

/**
 * A short, quotable reference for one account: "ISK-4F2A9C01".
 *
 * Derived from the account id rather than counted, because a counted
 * reference tells every customer roughly how many sales we have made -
 * order 10,482 is a number a competitor can read off a PDF footer. This
 * leaks nothing and is stable for the life of the account, which is what
 * support needs when somebody quotes it down the phone.
 */
export function accountReference(userId: string): string {
  const hex = userId.replace(/[^0-9a-f]/gi, '').toUpperCase();

  if (hex.length < 8) {
    throw new Error('An account reference needs at least 8 hex digits of id.');
  }

  return `ISK-${hex.slice(-8)}`;
}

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
