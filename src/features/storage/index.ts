/**
 * index.ts
 * The storage feature's browser-safe surface: key rules, nothing else.
 * Called by: anything that needs to build or check an object key.
 *
 * No AWS SDK and no credentials reach here, which is what makes it safe to
 * import from a component or a test. The bucket itself is behind
 * `./server`, which is marked `server-only`.
 */
export {
  accountReference,
  isSafeStorageKey,
  MARKED_PREFIX,
  markedPageKey,
  PAGES_PREFIX,
  pageImageKey,
  STAMPED_PREFIX,
  safeDownloadFilename,
  stampedCopyKey,
  WORKBOOK_PREFIX,
  workbookKey,
} from './keys';
