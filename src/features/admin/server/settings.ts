/**
 * settings.ts
 * Reading and writing how the store runs.
 * Called by: the /admin/settings page, the action behind it, and the
 * New workbook screen, which takes its defaults from here.
 *
 * The read is deliberately cheap and total: one row, always present
 * because the migration created it, so callers never branch on
 * "settings not set up yet".
 */
import type { Db } from '@/db/client';
import { storeSettings } from '@/db/schema';

export interface StoreSettings {
  storeName: string;
  supportEmail: string | null;
  defaultDownloadLimit: number;
  defaultStampDownloads: boolean;
}

/**
 * What a reader gets if the row has somehow gone.
 *
 * Not a convenience. The alternative is for every caller - including
 * the New workbook form - to handle null, and the realistic failure
 * here is a fresh database somebody forgot to migrate. Falling back to
 * the same values the migration would have written keeps a developer
 * machine working instead of throwing on an unrelated screen.
 */
const FALLBACK: StoreSettings = {
  storeName: 'Infotech Skills',
  supportEmail: null,
  defaultDownloadLimit: 5,
  defaultStampDownloads: true,
};

export function createStoreSettingsRepository(db: Db) {
  return {
    async get(): Promise<StoreSettings> {
      const [row] = await db.select().from(storeSettings).limit(1);
      if (!row) return FALLBACK;

      return {
        storeName: row.storeName,
        supportEmail: row.supportEmail,
        defaultDownloadLimit: row.defaultDownloadLimit,
        defaultStampDownloads: row.defaultStampDownloads,
      };
    },

    /**
     * Writes every field, and takes no id.
     *
     * No `where`: there is one row and the database enforces that, so
     * an UPDATE with no condition touches exactly it. Writing all four
     * rather than a patch means the screen's Save sends what the screen
     * shows, which is the only way the "unsaved changes" bar can be
     * honest about what Discard would throw away.
     */
    async update(input: StoreSettings): Promise<void> {
      await db.update(storeSettings).set({
        storeName: input.storeName,
        supportEmail: input.supportEmail,
        defaultDownloadLimit: input.defaultDownloadLimit,
        defaultStampDownloads: input.defaultStampDownloads,
        updatedAt: new Date(),
      });
    },
  };
}
