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
export type DownloadDecision =
  | { status: 'ready'; url: string; filename: string; versionId: string }
  | { status: 'unauthenticated' }
  | { status: 'denied'; reason: 'no-such-product' | 'not-entitled' }
  | { status: 'unpublished'; productId: string };

export interface ProductForDownload {
  id: string;
  title: string;
}

export interface VersionForDownload {
  id: string;
  storageKey: string;
  versionLabel: string;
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
  };
}

export function createDownloadsService(deps: DownloadDeps) {
  const { products, versions, entitlements, storage, stamping, events } = deps;
  const now = deps.now ?? (() => new Date());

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
  ): Promise<string> {
    const extension = version.storageKey.split('.').pop() ?? '';

    if (extension.toLowerCase() !== 'pdf') {
      return version.storageKey;
    }

    const key = stampedCopyKey({
      userId: user.id,
      versionId: version.id,
      extension,
    });

    if (await storage.exists(key)) {
      return key;
    }

    const master = await storage.get(version.storageKey);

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
    }): Promise<DownloadDecision> {
      if (!input.user) {
        return { status: 'unauthenticated' };
      }

      const user = input.user;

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
      const key = await deliverableKey(user, version);

      await events.record({
        userId: user.id,
        productId: product.id,
        versionId: version.id,
      });

      const filename = safeDownloadFilename(
        `${product.title} ${version.versionLabel}`,
        /*
         * From the key, not from the product. The key's extension is what
         * the bytes in the bucket actually are; a title can say anything.
         */
        version.storageKey.split('.').pop() ?? '',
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
