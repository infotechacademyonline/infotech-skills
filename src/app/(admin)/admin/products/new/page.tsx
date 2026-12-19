import type { Metadata } from 'next';
import { getDb } from '@/db';
import {
  NewWorkbookForm,
  type TrackOption,
} from '@/features/admin/components/new-workbook-form';
import { requireStaff } from '@/features/admin/server/guard';
import { createStoreSettingsRepository } from '@/features/admin/server/settings';
import { catalog } from '@/features/catalog/server';

export const metadata: Metadata = { title: 'New workbook' };
export const dynamic = 'force-dynamic';

export default async function NewWorkbookPage() {
  await requireStaff();

  /*
   * Tracks are read here and handed down rather than fetched inside the
   * form. The form is a client component, and the six tracks are the
   * same for everyone: fetching them on the client would mean an empty
   * set of chips on first paint and a round trip to fill them in.
   */
  const tracks: TrackOption[] = (await catalog().getTracks()).map((track) => ({
    id: track.id,
    slug: track.slug,
    name: track.name,
    colourToken: track.colourToken,
  }));

  /*
   * The form draws its own heading and breadcrumb. The design puts the
   * save and publish buttons on the same row as those, and a button has
   * to be inside the <form> it submits, so the whole header belongs to
   * the client component rather than being split across two files and
   * lined up by hand.
   */
  /*
   * The defaults a new workbook starts with, from Settings. Read here
   * rather than hard-coded in the form, so changing them under
   * Downloads & security actually changes what this screen offers.
   */
  const settings = await createStoreSettingsRepository(getDb()).get();

  return (
    <NewWorkbookForm
      tracks={tracks}
      defaults={{
        downloadLimit: settings.defaultDownloadLimit,
        stampDownloads: settings.defaultStampDownloads,
      }}
    />
  );
}
