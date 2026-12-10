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
import { safeDownloadFilename } from '@/features/storage';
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
  events: {
    record(input: {
      userId: string;
      productId: string;
      versionId: string;
    }): Promise<void>;
  };
}

export function createDownloadsService(deps: DownloadDeps) {
  const { products, versions, entitlements, storage, events } = deps;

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
      userId: string | null;
    }): Promise<DownloadDecision> {
      if (!input.userId) {
        return { status: 'unauthenticated' };
      }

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
        input.userId,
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
      await events.record({
        userId: input.userId,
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
        key: version.storageKey,
        expiresInSeconds: SIGNED_URL_DEFAULT_SECONDS,
        filename,
      });

      return { status: 'ready', url, filename, versionId: version.id };
    },
  };
}
