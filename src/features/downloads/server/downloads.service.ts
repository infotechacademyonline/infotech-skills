import 'server-only';

/**
 * downloads.service.ts
 * Deciding whether somebody may have a file, and minting the link if so.
 * Called by: the /api/download/[slug] route handler.
 *
 * Every dependency arrives as an argument, so the decision table below can
 * be tested without a database, a bucket or a signed URL. That matters more
 * here than anywhere else in the application: this is the paywall, and the
 * cases worth proving are all REFUSALS.
 *
 * Why every refusal is the same refusal
 * -------------------------------------
 * There are four distinct reasons to say no - no such workbook, not signed
 * in, signed in but never bought it, bought it but nothing is published -
 * and the first three answer the client identically: 404, with a body that
 * says nothing.
 *
 * Because a 403 is an admission. "You are not allowed this" tells the caller
 * the thing EXISTS, so anyone holding a list of slugs can sort it into real
 * and fake by reading status codes, and anyone probing for what a customer
 * owns can learn it one request at a time. The same reasoning governs
 * /api/v1/orders/:id, and it is worth being consistent: an attacker learns
 * from the difference between endpoints too.
 *
 * The fourth - entitled, but no file published - is OURS, not theirs. It
 * still answers 404, because there is genuinely nothing to send, but it is
 * reported separately so it can be logged loudly. A paying customer meeting
 * that case is a support ticket we should hear about before they write it.
 */
import type { EntitlementAccess } from '@/features/entitlements';
import type { StampDetails } from '@/features/stamping/stamp';
import {
  accountReference,
  safeDownloadFilename,
  stampedCopyKey,
} from '@/features/storage';
/*
 * From the PORT, not from '@/features/storage/server'.
 *
 * That barrel wires a real S3 client, which means importing it validates
 * the whole environment - so a unit test of this decision table would have
 * demanded a bucket, a region and two keys before it could run a single
 * assertion about who is refused. A port file holds types and constants and
 * touches nothing, which is what makes the tests next door cost nothing.
 */
import {
  SIGNED_URL_DEFAULT_SECONDS,
  type StoragePort,
} from '@/features/storage/server/storage.port';

/** What the route should do. One case per distinguishable outcome. */
/**
 * How many downloads one buyer gets of one product when nobody has decided
 * otherwise for it. Blueprint section 12: five.
 *
 * Not "five per month". A workbook is a file somebody bought; five is the
 * allowance for losing it, moving laptops and one spare. It exists so a
 * leaked account cannot be used as a public mirror, not to ration reading.
 */
export const DEFAULT_DOWNLOAD_LIMIT = 5;

/**
 * How many downloads of ANY product one account gets per hour.
 *
 * This is the one that catches the case the per-product limit cannot: a
 * shared login working through the whole catalogue, five from each. It is
 * deliberately far above what a real person does in an hour, so hitting it
 * is evidence rather than inconvenience.
 */
export const HOURLY_DOWNLOAD_LIMIT = 20;

const HOUR_IN_MS = 60 * 60 * 1000;

export type DownloadDecision =
  | { status: 'ready'; url: string; filename: string; versionId: string }
  | { status: 'unauthenticated' }
  | { status: 'denied'; reason: 'no-such-product' | 'not-entitled' }
  | { status: 'unpublished'; productId: string }
  /**
   * Entitled, but has had enough for now.
   *
   * `scope` separates the two refusals because they are different events
   * for the person reading them. 'product' is permanent until support
   * intervenes; 'hourly' clears by itself, which is why only it carries
   * `retryAfterSeconds`. Telling somebody at the per-product limit to try
   * again in 40 minutes would be a lie.
   */
  | {
      status: 'limit-reached';
      scope: 'product' | 'hourly';
      limit: number;
      retryAfterSeconds: number | null;
    };

export interface ProductForDownload {
  id: string;
  title: string;
  /** NULL means this product has no opinion; DEFAULT_DOWNLOAD_LIMIT applies. */
  downloadLimit: number | null;
}

export interface VersionForDownload {
  id: string;
  storageKey: string;
  versionLabel: string;
  answerSheetStorageKey?: string | null;
  answerSheetFilename?: string | null;
}

/**
 * One file of a release, for a request that named a file rather than a
 * role. Only what signing and stamping need - the audience is not here,
 * because this endpoint already requires `download` access and anyone
 * who has it is a buyer. Audience is the reader's question.
 */
export interface FileForDownload {
  id: string;
  versionId: string;
  role: 'workbook' | 'answer_sheet' | 'extra';
  storageKey: string;
  filename: string;
}

/** Who is downloading, as the stamp needs them. */
export interface DownloaderForDownload {
  id: string;
  name: string;
  email: string;
}

export interface DownloadDeps {
  products: {
    findBySlug(slug: string): Promise<ProductForDownload | null>;
  };
  versions: {
    findCurrent(productId: string): Promise<VersionForDownload | null>;
  };
  /*
   * Only consulted when a request names a file id, so it is optional: a
   * caller that only ever asks for the workbook needs no file lookup,
   * and requiring one would mean every existing construction site
   * passing a dependency it does not use.
   */
  files?: {
    byId(fileId: string): Promise<FileForDownload | null>;
  };
  entitlements: {
    hasAccess(
      userId: string,
      productId: string,
      required: EntitlementAccess,
    ): Promise<boolean>;
  };
  storage: StoragePort;
  stamping: {
    stamp(source: Uint8Array, details: StampDetails): Promise<Uint8Array>;
  };
  /* Injected so a test can fix the date the stamp carries. */
  now?: () => Date;
  events: {
    record(input: {
      userId: string;
      productId: string;
      versionId: string;
    }): Promise<void>;
    countSince(input: {
      userId: string;
      productId: string;
      since?: Date;
    }): Promise<number>;
    countForUserSince(input: { userId: string; since: Date }): Promise<{
      count: number;
      oldestAt: Date | null;
    }>;
  };
}

export function createDownloadsService(deps: DownloadDeps) {
  const { products, versions, entitlements, storage, stamping, events, files } =
    deps;
  const now = deps.now ?? (() => new Date());

  /**
   * Has this person had enough for now?
   *
   * Returns the refusal, or null to carry on. Neither count excludes
   * anything: a repeat download of a file they already have still counts,
   * because the limit is on how many times the file leaves us, not on how
   * many distinct files they hold.
   *
   * The per-product cap is asked first even though the hourly one is
   * cheaper to hit. Somebody over both should be told the one that will
   * still be true tomorrow.
   */
  async function limitReached(
    userId: string,
    product: ProductForDownload,
  ): Promise<Extract<DownloadDecision, { status: 'limit-reached' }> | null> {
    const limit = product.downloadLimit ?? DEFAULT_DOWNLOAD_LIMIT;

    const forProduct = await events.countSince({
      userId,
      productId: product.id,
    });

    if (forProduct >= limit) {
      return {
        status: 'limit-reached',
        scope: 'product',
        limit,
        retryAfterSeconds: null,
      };
    }

    const recent = await events.countForUserSince({
      userId,
      since: new Date(now().getTime() - HOUR_IN_MS),
    });

    if (recent.count >= HOURLY_DOWNLOAD_LIMIT) {
      /*
       * A rolling hour reopens when its oldest event ages out of it, not
       * on the hour, so that is what the customer is told.
       *
       * `oldestAt` cannot really be null here - a count of twenty means
       * twenty rows - but the query types it nullable, and asserting it
       * away to flatter the types would be the wrong way round. A whole
       * hour is the honest answer when we genuinely do not know.
       */
      const reopensAt = recent.oldestAt
        ? recent.oldestAt.getTime() + HOUR_IN_MS
        : now().getTime() + HOUR_IN_MS;

      return {
        status: 'limit-reached',
        scope: 'hourly',
        limit: HOURLY_DOWNLOAD_LIMIT,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((reopensAt - now().getTime()) / 1000),
        ),
      };
    }

    return null;
  }

  /**
   * The key to hand the customer, stamping it first if need be.
   *
   * Three properties worth naming, because each was a choice:
   *
   * It is still a REDIRECT. Stamping could have meant streaming the file
   * through the application on every download; instead the stamped copy
   * is written to the bucket once and every download after that is the
   * same cheap 302 as before. The first download pays for the stamping,
   * and only the first.
   *
   * The race is harmless, which is why `stampPdf` was made
   * deterministic. Two simultaneous first downloads both see no copy,
   * both stamp, and both write - and because the same bytes and the same
   * details produce the same file, the loser of that race overwrites the
   * winner with an identical object. No lock needed for a write that
   * cannot disagree with itself.
   *
   * A non-PDF is served unstamped. An epub is publishable today and
   * pdf-lib cannot touch it, and refusing a download that works now
   * would be a worse answer than a weaker one. It is a real gap, and it
   * is recorded as one.
   */
  async function deliverableKey(
    user: DownloaderForDownload,
    version: VersionForDownload,
    documentRole: 'workbook' | 'answer_sheet' | 'extra',
    /*
     * A file addressed by id. When given, its key is the source and its
     * id goes into the stamped copy's key - a release can carry several
     * extras, and without the id they would all stamp to one name.
     */
    file?: { id: string; storageKey: string } | null,
  ): Promise<string> {
    const sourceKey = file
      ? file.storageKey
      : documentRole === 'answer_sheet'
        ? version.answerSheetStorageKey
        : version.storageKey;

    if (!sourceKey) {
      throw new Error('The requested document is not published.');
    }

    const extension = sourceKey.split('.').pop() ?? '';

    if (extension.toLowerCase() !== 'pdf') {
      return sourceKey;
    }

    const key = stampedCopyKey({
      userId: user.id,
      versionId: version.id,
      extension,
      documentRole,
      ...(file ? { fileId: file.id } : {}),
    });

    if (await storage.exists(key)) {
      return key;
    }

    const master = await storage.get(sourceKey);

    const stamped = await stamping.stamp(master, {
      licensedTo: user.name,
      email: user.email,
      reference: accountReference(user.id),
      issuedAt: now(),
    });

    await storage.put({
      key,
      body: stamped,
      contentType: 'application/pdf',
    });

    return key;
  }

  return {
    /**
     * May this person download this workbook, and if so, from where?
     *
     * `userId` is null for a visitor who is not signed in. That is handled
     * separately from "signed in and not entitled" because the right answer
     * differs: a stranger should be invited to sign in, while somebody
     * already signed in must learn nothing at all.
     */
    async requestFor(input: {
      slug: string;
      user: DownloaderForDownload | null;
      documentRole?: 'workbook' | 'answer_sheet';
      /**
       * One file of the current release, by id. Takes precedence over
       * documentRole, which can only name the two a release has always
       * had.
       */
      fileId?: string;
    }): Promise<DownloadDecision> {
      if (!input.user) {
        return { status: 'unauthenticated' };
      }

      const user = input.user;
      const documentRole = input.documentRole ?? 'workbook';

      const product = await products.findBySlug(input.slug);

      if (!product) {
        return { status: 'denied', reason: 'no-such-product' };
      }

      /*
       * `download`, not `read_online`. The ranking in access.ts has download
       * outrank reading, so a member who may only read online holds an
       * entitlement for this product and still cannot have the file - which
       * is the entire point of there being two levels.
       */
      const allowed = await entitlements.hasAccess(
        user.id,
        product.id,
        'download',
      );

      if (!allowed) {
        return { status: 'denied', reason: 'not-entitled' };
      }

      /*
       * Asked before the version lookup, the storage read and the stamp:
       * all of that is work done for a request we are about to refuse. It
       * also keeps the answer true to what happened - somebody at their
       * limit should be told that, not that the product is unpublished,
       * on the day both are true.
       */
      const refusal = await limitReached(user.id, product);

      if (refusal) {
        return refusal;
      }

      const version = await versions.findCurrent(product.id);

      if (!version) {
        return { status: 'unpublished', productId: product.id };
      }

      /*
       * Recorded BEFORE the link is minted, and the order is deliberate.
       *
       * A signed URL is a capability: once it exists, the file can be
       * fetched, and nothing afterwards can withdraw it. So if the write
       * that counts this download fails, the honest outcome is that the
       * download does not happen - not that it happens uncounted. The
       * alternative leaks free downloads past 4.4's limit precisely when
       * the database is unhealthy, which is when abuse is hardest to spot.
       *
       * The cost is that an abandoned click still counts. That is the right
       * way round: a customer who is over the limit because of a click they
       * regretted writes to support, while a limit that quietly does not
       * apply is discovered by nobody.
       */
      /*
       * Stamped BEFORE the download is recorded, which is before the URL
       * is signed. The order is the same promise 4.2 made: nothing is
       * counted that did not happen, and no capability is handed out
       * that was not counted. A stamping failure means no event and no
       * link, which is the honest outcome.
       */
      /*
       * A request that named a file rather than a role.
       *
       * The file must belong to the CURRENT release of THIS product.
       * Without that check a file id from a superseded release, or from
       * another workbook entirely, would be handed to anybody holding an
       * entitlement for this one - the id is the only thing the caller
       * supplies, so it is the only thing that can be forged.
       */
      let file: FileForDownload | null = null;

      if (input.fileId) {
        if (!files) {
          throw new Error('This downloads service has no file lookup wired.');
        }

        file = await files.byId(input.fileId);

        if (!file || file.versionId !== version.id) {
          return { status: 'unpublished', productId: product.id };
        }
      }

      if (
        !file &&
        documentRole === 'answer_sheet' &&
        !version.answerSheetStorageKey
      ) {
        return { status: 'unpublished', productId: product.id };
      }

      const key = await deliverableKey(
        user,
        version,
        file ? file.role : documentRole,
        file,
      );

      await events.record({
        userId: user.id,
        productId: product.id,
        versionId: version.id,
      });

      const filename = file
        ? safeDownloadFilename(
            /* What staff uploaded, minus its extension - which is taken
               from the key below, because the key is what the bytes
               actually are. */
            file.filename.replace(/\.[^.]+$/, ''),
            file.storageKey.split('.').pop() ?? '',
          )
        : safeDownloadFilename(
            documentRole === 'answer_sheet' && version.answerSheetFilename
              ? version.answerSheetFilename.replace(/\.[^.]+$/, '')
              : `${product.title} ${version.versionLabel}`,
            /*
             * From the key, not from the product. The key's extension is what
             * the bytes in the bucket actually are; a title can say anything.
             */
            (documentRole === 'answer_sheet'
              ? version.answerSheetStorageKey
              : version.storageKey
            )
              ?.split('.')
              .pop() ?? '',
          );

      const url = await storage.signedDownloadUrl({
        key,
        expiresInSeconds: SIGNED_URL_DEFAULT_SECONDS,
        filename,
      });

      return { status: 'ready', url, filename, versionId: version.id };
    },
  };
}
