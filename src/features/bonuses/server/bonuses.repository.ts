/**
 * bonuses.repository.ts
 * The only way in and out of the free-bonus tables.
 * Called by: the admin Free bonuses tab, and the product page.
 *
 * A bonus is one of two things and the caller should not have to care
 * which. `listForProduct` flattens both into one row shape with a `kind`,
 * so the tab draws a list rather than two lists stitched together.
 *
 * The one asymmetry worth knowing: an uploaded ebook carries its own
 * worth, and a store workbook does not - its worth is its live price,
 * read here from `prices`. That is why `worthCents` on a store workbook
 * cannot be edited, and why the design draws a padlock beside it.
 *
 * Rules that live here rather than in a form, because a form is not in
 * the path when somebody posts to an action directly:
 *
 *  - a reorder names every bonus of the product, or it is refused;
 *  - a workbook cannot be its own bonus;
 *  - an ebook still attached to some workbook cannot be deleted from
 *    the library.
 */
import { and, asc, count, eq, inArray, max, ne, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { FileAudience } from '@/db/schema';
import {
  bonusEbooks,
  prices,
  productBonuses,
  productBonusSettings,
  products,
} from '@/db/schema';

/** What a bonus is: an ebook of our own, or a workbook from the store. */
export type BonusKind = 'ebook' | 'store_workbook';

export interface BonusRow {
  /** The attachment's id - what the tab removes and reorders. */
  id: string;
  kind: BonusKind;
  title: string;
  oneLiner: string;
  /**
   * Null means "not priced yet", which the design draws in red and
   * warns about. For a store workbook it means the workbook has no
   * active price, which is a different problem with the same symptom.
   */
  worthCents: number | null;
  sortOrder: number;
  /** Set for an ebook; the editor panel edits this row. */
  ebookId: string | null;
  /** Set for a store workbook; the cover and link come from it. */
  productId: string | null;
  productSlug: string | null;
  filename: string | null;
  fileSizeBytes: number | null;
  coverStorageKey: string | null;
  /**
   * How many OTHER workbooks also give this ebook away. Zero reads as
   * "Uploaded PDF" in the tab; more reads as "Bonus library · also in N
   * other workbooks". Computed rather than stored, so it cannot drift.
   */
  alsoOnOtherProducts: number;
}

export interface BonusSettings {
  enabled: boolean;
  audience: FileAudience;
  showWorth: boolean;
  endsAt: Date | null;
  revokeOnRefund: boolean;
}

/** What a workbook with no settings row gets. Absence is the default. */
export const DEFAULT_BONUS_SETTINGS: BonusSettings = {
  enabled: false,
  audience: 'buyers_only',
  showWorth: true,
  endsAt: null,
  revokeOnRefund: true,
};

export interface LibraryEbook {
  id: string;
  title: string;
  oneLiner: string;
  worthCents: number | null;
  filename: string;
  fileSizeBytes: number | null;
  coverStorageKey: string | null;
  /** How many workbooks give it away now. */
  usedOnProducts: number;
}

export interface NewBonusEbook {
  /**
   * Minted by the caller, because the storage key is built from it
   * before the row exists. Letting the database choose would mean a key
   * that names a different id than the row it belongs to - which is a
   * bug this project has already had once, in version files.
   */
  id: string;
  title: string;
  oneLiner?: string;
  worthCents?: number | null;
  storageKey: string;
  filename: string;
  fileSizeBytes?: number | null;
  pageCount?: number | null;
  checksumSha256?: string | null;
}

/** Refused for a reason staff should see, rather than a 500. */
export class BonusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BonusError';
  }
}

export function createBonusesRepository(db: Db) {
  /**
   * The live price of a store workbook, in cents.
   *
   * A correlated subquery rather than a join: a product has many price
   * rows and only one active one, and a join would multiply the bonus
   * rows by the history. `limit 1` is belt and braces - a partial unique
   * index already allows only one active row per product and currency.
   */
  const livePrice = sql<number | null>`(
    select ${prices.amountCents} from ${prices}
    where ${prices.productId} = ${productBonuses.bonusProductId}
      and ${prices.active}
      and ${prices.interval} = 'one_time'
    limit 1
  )`;

  /** How many OTHER products give the same ebook away. */
  const alsoElsewhere = sql<number>`(
    select count(*)::int from ${productBonuses} as other
    where other.bonus_ebook_id = ${productBonuses.bonusEbookId}
      and other.product_id <> ${productBonuses.productId}
  )`;

  return {
    /** Every bonus on one workbook, in the order buyers see them. */
    async listForProduct(productId: string): Promise<BonusRow[]> {
      const rows = await db
        .select({
          id: productBonuses.id,
          sortOrder: productBonuses.sortOrder,
          ebookId: productBonuses.bonusEbookId,
          bonusProductId: productBonuses.bonusProductId,
          ebookTitle: bonusEbooks.title,
          ebookOneLiner: bonusEbooks.oneLiner,
          ebookWorth: bonusEbooks.worthCents,
          ebookFilename: bonusEbooks.filename,
          ebookSize: bonusEbooks.fileSizeBytes,
          ebookCover: bonusEbooks.coverStorageKey,
          productTitle: products.title,
          productSubtitle: products.subtitle,
          productSlug: products.slug,
          productThumbnail: products.thumbnailKey,
          productPrice: livePrice,
          alsoOnOtherProducts: alsoElsewhere,
        })
        .from(productBonuses)
        .leftJoin(bonusEbooks, eq(bonusEbooks.id, productBonuses.bonusEbookId))
        .leftJoin(products, eq(products.id, productBonuses.bonusProductId))
        .where(eq(productBonuses.productId, productId))
        .orderBy(asc(productBonuses.sortOrder), asc(productBonuses.id));

      return rows.map((row) => {
        const isEbook = row.ebookId !== null;

        return {
          id: row.id,
          kind: isEbook ? 'ebook' : 'store_workbook',
          title: (isEbook ? row.ebookTitle : row.productTitle) ?? '',
          oneLiner: (isEbook ? row.ebookOneLiner : row.productSubtitle) ?? '',
          worthCents: isEbook ? row.ebookWorth : (row.productPrice ?? null),
          sortOrder: row.sortOrder,
          ebookId: row.ebookId,
          productId: row.bonusProductId,
          productSlug: row.productSlug ?? null,
          filename: isEbook ? row.ebookFilename : null,
          fileSizeBytes: isEbook ? row.ebookSize : null,
          coverStorageKey: isEbook ? row.ebookCover : row.productThumbnail,
          alsoOnOtherProducts: isEbook ? row.alsoOnOtherProducts : 0,
        };
      });
    },

    /**
     * How many bonuses a workbook gives away, for the tab's badge.
     *
     * Its own count rather than listForProduct().length: the badge is
     * drawn on every tab, and the full list joins two tables and runs
     * two correlated subqueries for information a number does not use.
     */
    async countForProduct(productId: string): Promise<number> {
      const [row] = await db
        .select({ n: count() })
        .from(productBonuses)
        .where(eq(productBonuses.productId, productId));

      return row?.n ?? 0;
    },

    /** The switches above the list, or their defaults. */
    async settingsFor(productId: string): Promise<BonusSettings> {
      const [row] = await db
        .select({
          enabled: productBonusSettings.enabled,
          audience: productBonusSettings.audience,
          showWorth: productBonusSettings.showWorth,
          endsAt: productBonusSettings.endsAt,
          revokeOnRefund: productBonusSettings.revokeOnRefund,
        })
        .from(productBonusSettings)
        .where(eq(productBonusSettings.productId, productId))
        .limit(1);

      return row ?? DEFAULT_BONUS_SETTINGS;
    },

    /**
     * Write the switches, creating the row the first time.
     *
     * Every field is optional and an absent one is left alone, which is
     * what lets one toggle post on its own without the others having to
     * ride along as hidden inputs.
     */
    async saveSettings(
      productId: string,
      values: Partial<BonusSettings>,
    ): Promise<void> {
      const given = {
        ...(values.enabled === undefined ? {} : { enabled: values.enabled }),
        ...(values.audience === undefined ? {} : { audience: values.audience }),
        ...(values.showWorth === undefined
          ? {}
          : { showWorth: values.showWorth }),
        ...(values.endsAt === undefined ? {} : { endsAt: values.endsAt }),
        ...(values.revokeOnRefund === undefined
          ? {}
          : { revokeOnRefund: values.revokeOnRefund }),
      };

      await db
        .insert(productBonusSettings)
        .values({ productId, ...DEFAULT_BONUS_SETTINGS, ...given })
        .onConflictDoUpdate({
          target: productBonusSettings.productId,
          set: { ...given, updatedAt: new Date() },
        });
    },

    /** Put a new ebook in the library. It is not yet anybody's bonus. */
    async createEbook(input: NewBonusEbook): Promise<void> {
      await db.insert(bonusEbooks).values({
        id: input.id,
        title: input.title,
        oneLiner: input.oneLiner ?? '',
        worthCents: input.worthCents ?? null,
        storageKey: input.storageKey,
        filename: input.filename,
        fileSizeBytes: input.fileSizeBytes ?? null,
        pageCount: input.pageCount ?? null,
        checksumSha256: input.checksumSha256 ?? null,
      });
    },

    /**
     * Edit one library ebook - which edits it everywhere, because that
     * is what "edit it once, it updates everywhere" means.
     */
    async updateEbook(
      ebookId: string,
      values: { title?: string; oneLiner?: string; worthCents?: number | null },
    ): Promise<void> {
      const given = {
        ...(values.title === undefined ? {} : { title: values.title }),
        ...(values.oneLiner === undefined ? {} : { oneLiner: values.oneLiner }),
        ...(values.worthCents === undefined
          ? {}
          : { worthCents: values.worthCents }),
      };

      if (Object.keys(given).length === 0) return;

      await db
        .update(bonusEbooks)
        .set({ ...given, updatedAt: new Date() })
        .where(eq(bonusEbooks.id, ebookId));
    },

    /** Everything in the library, for the "reuse one" picker. */
    async library(): Promise<LibraryEbook[]> {
      /*
       * The outer column is named in raw text, not as ${bonusEbooks.id}.
       * This query has no joins, so Drizzle renders its columns
       * UNQUALIFIED - which turned the correlation into
       * `where "bonus_ebook_id" = "id"`, and inside the subquery "id"
       * is product_bonuses' own id. It compared each row to itself and
       * returned 0 for everything, silently, because both names exist
       * in the inner table. Found by reading the generated SQL.
       */
      const used = sql<number>`(
        select count(*)::int from ${productBonuses}
        where product_bonuses.bonus_ebook_id = bonus_ebooks.id
      )`;

      return db
        .select({
          id: bonusEbooks.id,
          title: bonusEbooks.title,
          oneLiner: bonusEbooks.oneLiner,
          worthCents: bonusEbooks.worthCents,
          filename: bonusEbooks.filename,
          fileSizeBytes: bonusEbooks.fileSizeBytes,
          coverStorageKey: bonusEbooks.coverStorageKey,
          usedOnProducts: used,
        })
        .from(bonusEbooks)
        .orderBy(asc(bonusEbooks.title));
    },

    /** Hang an existing library ebook on a workbook. */
    async attachEbook(productId: string, ebookId: string): Promise<string> {
      return attach(productId, { bonusEbookId: ebookId });
    },

    /** Give another workbook away with this one. */
    async attachProduct(
      productId: string,
      bonusProductId: string,
    ): Promise<string> {
      if (productId === bonusProductId) {
        throw new BonusError('A workbook cannot be its own free bonus.');
      }

      return attach(productId, { bonusProductId });
    },

    /**
     * Take a bonus off a workbook.
     *
     * The ebook itself stays in the library - that is the whole point of
     * a library, and the design's "reuse one you've added before" would
     * be a lie if removing it from one workbook destroyed it.
     */
    async detach(productId: string, bonusId: string): Promise<void> {
      const deleted = await db
        .delete(productBonuses)
        .where(
          and(
            eq(productBonuses.id, bonusId),
            eq(productBonuses.productId, productId),
          ),
        )
        .returning({ id: productBonuses.id });

      if (deleted.length === 0) {
        throw new BonusError('That bonus is not on this workbook.');
      }
    },

    /**
     * Put the bonuses in the given order.
     *
     * `orderedIds` must be exactly this workbook's bonuses - every one,
     * nothing else. A half-applied order is worse than a refused one:
     * the list would renumber around a gap and staff would be looking at
     * an order the store does not use.
     */
    async reorder(productId: string, orderedIds: string[]): Promise<void> {
      await db.transaction(async (tx) => {
        const current = await tx
          .select({ id: productBonuses.id })
          .from(productBonuses)
          .where(eq(productBonuses.productId, productId));

        const have = new Set(current.map((r) => r.id));
        const want = new Set(orderedIds);

        if (
          have.size !== want.size ||
          orderedIds.some((id) => !have.has(id)) ||
          orderedIds.length !== want.size
        ) {
          throw new BonusError(
            'That order does not match this workbook’s bonuses.',
          );
        }

        if (orderedIds.length === 0) return;

        /* One statement, so no row is ever briefly out of order. */
        await tx
          .update(productBonuses)
          .set({
            sortOrder: sql`case ${productBonuses.id} ${sql.join(
              orderedIds.map(
                (id, index) => sql`when ${id}::uuid then ${index}::integer`,
              ),
              sql` `,
            )} end`,
            updatedAt: new Date(),
          })
          .where(inArray(productBonuses.id, orderedIds));
      });
    },

    /**
     * Remove an ebook from the library for good.
     *
     * Refused while any workbook still gives it away. The foreign key
     * would refuse it too; this fails earlier and in words.
     */
    async deleteEbook(ebookId: string): Promise<void> {
      const [used] = await db
        .select({ n: count() })
        .from(productBonuses)
        .where(eq(productBonuses.bonusEbookId, ebookId));

      const n = used?.n ?? 0;

      if (n > 0) {
        throw new BonusError(
          `Still a bonus on ${n} workbook${n === 1 ? '' : 's'}. Remove it there first.`,
        );
      }

      await db.delete(bonusEbooks).where(eq(bonusEbooks.id, ebookId));
    },

    /** Workbooks that could be given away with this one. */
    async giveableProducts(
      productId: string,
    ): Promise<{ id: string; title: string; slug: string }[]> {
      return db
        .select({
          id: products.id,
          title: products.title,
          slug: products.slug,
        })
        .from(products)
        .where(
          and(ne(products.id, productId), eq(products.status, 'published')),
        )
        .orderBy(asc(products.title));
    },
  };

  /** Append at the end, inside a transaction so two adds cannot tie. */
  async function attach(
    productId: string,
    source: { bonusEbookId?: string; bonusProductId?: string },
  ): Promise<string> {
    return db.transaction(async (tx) => {
      const [{ highest } = { highest: null }] = await tx
        .select({ highest: max(productBonuses.sortOrder) })
        .from(productBonuses)
        .where(eq(productBonuses.productId, productId));

      const [row] = await tx
        .insert(productBonuses)
        .values({
          productId,
          bonusEbookId: source.bonusEbookId ?? null,
          bonusProductId: source.bonusProductId ?? null,
          sortOrder: (highest ?? -1) + 1,
        })
        .returning({ id: productBonuses.id });

      return (row as { id: string }).id;
    });
  }
}

export type BonusesRepository = ReturnType<typeof createBonusesRepository>;
