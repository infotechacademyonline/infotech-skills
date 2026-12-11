import 'server-only';

/**
 * storage.port.ts
 * What the application needs from a private bucket, and nothing more.
 * Called by: the S3 adapter, its tests, and (from 4.2) the download route.
 *
 * Same shape as the payments and Stripe-events ports. Three reasons it is
 * worth an interface rather than importing the AWS SDK where it is used:
 *
 *   1. The download route's interesting logic is an entitlement check and a
 *      404-not-403 decision. Testing that through the SDK would mean either
 *      a network call or a mock imitating somebody else's object graph.
 *   2. The bucket is one of the two things in this system that will be
 *      swapped for a managed service (the other is email). A named seam is
 *      cheaper than finding every call site later.
 *   3. It documents the total surface we depend on. Everything AWS can do
 *      and we do not use is a thing we cannot accidentally start relying on.
 */

/** Thrown when the bucket is reachable but refuses what we asked. */
export class StorageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
  }
}

/**
 * How long a download link may live.
 *
 * The blueprint asks for five minutes, which is the default below. The cap
 * is the part that matters: a signed URL is a bearer token in a string, so
 * its lifetime is how long a leaked one keeps working. Fifteen minutes is
 * generous for a click-to-download and still short enough that a URL pasted
 * into a group chat is dead before most people read it.
 *
 * Enforced in the adapter rather than trusted from the caller, because the
 * caller that gets this wrong will be a future one in a hurry.
 */
export const SIGNED_URL_DEFAULT_SECONDS = 300;
export const SIGNED_URL_MAX_SECONDS = 900;

export interface SignedDownloadRequest {
  /** The object key. Validated before it reaches the bucket. */
  key: string;
  /** Seconds. Clamped to [1, SIGNED_URL_MAX_SECONDS]. */
  expiresInSeconds?: number;
  /**
   * What the browser should call the saved file. Optional, and sanitised
   * before it goes anywhere near a header - see safeDownloadFilename.
   */
  filename?: string;
}

export interface StoragePort {
  /**
   * A URL that downloads one object and then stops working.
   *
   * Minting one is NOT an access decision. This function asks no questions
   * about who is calling: the entitlement check belongs to the caller, and
   * keeping it out of here is what stops a future route from believing the
   * bucket is checking something on its behalf.
   */
  signedDownloadUrl(request: SignedDownloadRequest): Promise<string>;

  /** Write an object. The admin upload path and the seed script use this. */
  put(input: {
    key: string;
    body: Uint8Array | string;
    contentType: string;
  }): Promise<void>;

  /**
   * Is there an object at this key?
   *
   * Worth having because a database row claiming a file and a bucket that
   * never received it is the exact shape of "the customer paid and the
   * download 404s", and it is cheap to check before promising a link.
   */
  exists(key: string): Promise<boolean>;

  /**
   * The whole object, in memory.
   *
   * The only reader of a stored file, and deliberately the last method
   * added: until stamping, nothing in the application needed to SEE a
   * workbook, only to hand out links to it. That was a good property -
   * a 60 MB download cost us no memory - and this gives it up for the
   * one operation that cannot avoid it, since a PDF cannot be stamped
   * without being parsed.
   */
  get(key: string): Promise<Uint8Array>;
}
