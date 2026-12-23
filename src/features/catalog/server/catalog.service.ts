/**
 * catalog.service.ts
 * The catalog's rules: what a shop page consists of, how prices are
 * presented, what happens when something is not found.
 * Called by: src/features/catalog/index.ts, and through it the app's pages.
 *
 * No SQL in this file and no tables imported. It asks the repository for
 * rows and decides what they mean. Blueprint section 14: "Pages in app/ only
 * fetch data and render; logic lives in features/&ast;/server".
 *
 * The most important thing it does is hand out `Money`, never a loose
 * number. A page that receives `amountCents: 2900` can do arithmetic on it,
 * and the first person who writes `price / 100 * 0.7` reintroduces exactly
 * the floating-point bug src/lib/money.ts exists to prevent.
 */
import { format, type Money, money } from '@/lib/money';
import type { ShopFilters } from '../schemas';
import { parseStory } from '../story';
import type { CatalogRepository } from './catalog.repository';

export interface TrackSummary {
  id: string;
  slug: string;
  name: string;
  icon: string;
  colourToken: string;
}

export interface ShopProduct {
  /** Stable database id used by cart and checkout; legacy card fixtures may omit it. */
  id?: string;
  slug: string;
  title: string;
  subtitle: string | null;
  level: string;
  /**
   * 'pdf' | 'bundle' | 'video_course' | 'file_pack'. Carried to the card so
   * the grid can say what a thing IS when that is not obvious, which matters
   * now the shop is not only workbooks.
   */
  type: string;
  isFree: boolean;
  membersIncluded: boolean;
  includesAnswerSheet?: boolean;
  thumbnailUrl?: string | null;
  /** Null for a free product: it has no price row, which is not a price of zero. */
  price: Money | null;
  /** Ready to render, so no two components format money differently. */
  priceLabel: string;
  /** For the coloured chips on the card. Usually one, occasionally two. */
  tracks: TrackSummary[];
}

export interface ShopPage {
  products: ShopProduct[];
  tracks: TrackSummary[];
  activeTrack: TrackSummary | null;
  filters: ShopFilters;
  total: number;
  page: number;
  perPage: number;
  pageCount: number;
  /** True when filters are in play, so the empty state can offer to clear them. */
  isFiltered: boolean;
}

/** Thrown when a filter names something that does not exist. */
export class TrackNotFoundError extends Error {
  constructor(slug: string) {
    super(`No track with slug "${slug}"`);
    this.name = 'TrackNotFoundError';
  }
}

export function createCatalogService(repo: CatalogRepository) {
  /**
   * Turns a row's cents into Money, and into the one string the UI shows.
   *
   * Free is the interesting case. CertReady has no price row, so
   * `amountCents` is null — and "Free" is the honest label, not "$0.00",
   * which reads like a bug or a mistake in a shop.
   */
  const toShopProduct = (
    row: {
      id: string;
      slug: string;
      title: string;
      subtitle: string | null;
      level: string;
      type: string;
      isFree: boolean;
      membersIncluded: boolean;
      includesAnswerSheet: boolean;
      thumbnailKey: string | null;
      amountCents: number | null;
    },
    tracksByProduct: Map<string, TrackSummary[]>,
  ): ShopProduct => {
    const price = row.amountCents === null ? null : money(row.amountCents);

    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      subtitle: row.subtitle,
      level: row.level,
      type: row.type,
      isFree: row.isFree,
      membersIncluded: row.membersIncluded,
      includesAnswerSheet: row.includesAnswerSheet,
      thumbnailUrl: row.thumbnailKey
        ? `/api/products/${encodeURIComponent(row.slug)}/thumbnail`
        : null,
      price,
      priceLabel: price === null ? 'Free' : format(price),
      /* Empty rather than undefined: a product with no track is odd but not
         broken, and the card should render without a special case. */
      tracks: tracksByProduct.get(row.id) ?? [],
    };
  };

  return {
    async getTracks(): Promise<TrackSummary[]> {
      const rows = await repo.listTracks();
      return rows.map((t) => ({
        id: t.id,
        slug: t.slug,
        name: t.name,
        icon: t.icon,
        colourToken: t.colourToken,
      }));
    },

    /**
     * One page of the shop.
     *
     * Tracks are fetched alongside the products because the filter sidebar
     * needs them on every render, and `Promise.all` makes the two queries
     * concurrent rather than sequential — the difference between one round
     * trip and two on every page view.
     */
    async getShopPage(filters: ShopFilters): Promise<ShopPage> {
      const allTracks = await repo.listTracks();

      let activeTrack: TrackSummary | null = null;
      if (filters.track) {
        const found = allTracks.find((t) => t.slug === filters.track);
        if (!found) {
          /*
           * A filter naming a non-existent track is a 404, not an empty
           * grid. Silently showing everything would tell a shopper their
           * filter worked and found nothing, which is a different and
           * misleading claim.
           */
          throw new TrackNotFoundError(filters.track);
        }
        activeTrack = found;
      }

      const [rows, total] = await Promise.all([
        repo.listProducts(filters, activeTrack?.id),
        repo.countProducts(filters, activeTrack?.id),
      ]);

      /*
       * The chips for the whole page in one query, then grouped in memory.
       * This has to wait for the listing, since it needs the ids the listing
       * chose — the one place in this method where a round trip is
       * unavoidable rather than merely convenient.
       */
      const trackRows = await repo.listTracksForProducts(rows.map((r) => r.id));
      const tracksByProduct = new Map<string, TrackSummary[]>();
      for (const row of trackRows) {
        const list = tracksByProduct.get(row.productId);
        const summary: TrackSummary = {
          id: row.id,
          slug: row.slug,
          name: row.name,
          icon: row.icon,
          colourToken: row.colourToken,
        };
        if (list) {
          list.push(summary);
        } else {
          tracksByProduct.set(row.productId, [summary]);
        }
      }

      return {
        products: rows.map((row) => toShopProduct(row, tracksByProduct)),
        tracks: allTracks,
        activeTrack,
        filters,
        total,
        page: filters.page,
        perPage: filters.perPage,
        /* At least 1, so an empty shop reads as "page 1 of 1", not "of 0". */
        pageCount: Math.max(1, Math.ceil(total / filters.perPage)),
        isFiltered: Boolean(filters.track || filters.level || filters.q),
      };
    },

    /**
     * Everything a product page needs, or null when there is no such
     * product. Null rather than a thrown error because "not found" is an
     * ordinary outcome for a public URL, and the page turns it into a 404.
     */
    async getProductPage(slug: string) {
      const found = await repo.findProductBySlug(slug);
      if (!found) {
        return null;
      }

      const { product, tracks, media, currentVersion, price } = found;
      const amount = price ? money(price.amountCents) : null;

      return {
        /*
         * The primary key, added in 3.2 so the Buy form has something to
         * post. Worth saying why this is fine while `storage_key` below is
         * not: a product id is an opaque handle to a PUBLIC row - this
         * whole page is public - and the checkout path re-checks that the
         * product is published and has an active price before charging
         * anybody, so a tampered value buys nothing a different product
         * page would not. A storage key, by contrast, IS the download.
         */
        id: product.id,
        slug: product.slug,
        title: product.title,
        subtitle: product.subtitle,
        descriptionMd: product.descriptionMd,
        /* Parsed, not trusted - see parseStory. Null here means this
           workbook still tells its story in the Markdown above. */
        storyBlocks: parseStory(product.storyBlocks),
        level: product.level,
        type: product.type,
        isFree: product.isFree,
        membersIncluded: product.membersIncluded,
        includesAnswerSheet: product.includesAnswerSheet,
        thumbnailUrl: product.thumbnailKey
          ? `/api/products/${encodeURIComponent(product.slug)}/thumbnail`
          : null,
        seoTitle: product.seoTitle ?? product.title,
        seoDescription: product.seoDescription ?? product.subtitle,
        tracks,
        /* Split so the page never has to filter media by kind itself. */
        cover: media.find((m) => m.kind === 'cover') ?? null,
        previewPages: media.filter((m) => m.kind === 'preview_page'),
        price: amount,
        priceLabel: amount === null ? 'Free' : format(amount),
        /*
         * Facts a shopper asks for before buying (blueprint section 4:
         * "number of pages"). Null when no version is published yet, which
         * the page must handle rather than printing "null pages".
         */
        pageCount: currentVersion?.pageCount ?? null,
        versionLabel: currentVersion?.versionLabel ?? null,
        /*
         * Deliberately NOT returned: storage_key and checksum. Those belong
         * to the download route, behind an entitlement check. A product page
         * is public, and anything it returns is effectively public too.
         */
      };
    },

    /** For sitemap.ts and generateStaticParams. */
    async getVisibleSlugs() {
      return repo.listVisibleSlugs();
    },
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
