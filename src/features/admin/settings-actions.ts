'use server';

/**
 * settings-actions.ts
 * Saving the Settings screen.
 * Called by: src/features/admin/components/admin-settings-page.tsx.
 *
 * Admin and above, not editor. The design says it plainly under Team &
 * roles - "Editor: products, files and reviews. No money or settings" -
 * and this is where that sentence is actually enforced.
 */

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { audit } from '@/features/audit/server';
import type { AdminFormState } from './actions';
import { requireAdmin } from './server/guard';
import { createStoreSettingsRepository } from './server/settings';

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * A plain-enough email check.
 *
 * Deliberately not a full RFC 5322 pattern. Those accept things no mail
 * server will take and reject things it would, and the only test that
 * settles whether an address works is sending to it. This catches the
 * mistake people actually make - a missing @ or a trailing comma - and
 * leaves the rest to the mailer.
 */
function looksLikeEmail(value: string): boolean {
  return /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(value);
}

export async function saveSettingsAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireAdmin();

  const storeName = text(formData.get('storeName'));
  const supportEmailInput = text(formData.get('supportEmail'));
  const downloadLimitInput = text(formData.get('defaultDownloadLimit'));
  const defaultStampDownloads = formData.get('defaultStampDownloads') !== null;

  if (!storeName) {
    return { error: 'The store needs a name. It goes on every receipt.' };
  }
  if (storeName.length > 120) {
    return { error: 'That store name is too long for a receipt.' };
  }

  /* Empty means "none set", which is allowed; a wrong one is not. */
  let supportEmail: string | null = null;
  if (supportEmailInput) {
    if (!looksLikeEmail(supportEmailInput)) {
      return { error: 'That support email does not look like an address.' };
    }
    supportEmail = supportEmailInput.toLowerCase();
  }

  const defaultDownloadLimit = Number(downloadLimitInput);
  if (
    !Number.isInteger(defaultDownloadLimit) ||
    defaultDownloadLimit < 1 ||
    defaultDownloadLimit > 100
  ) {
    return {
      error: 'Downloads per purchase has to be a whole number, 1 to 100.',
    };
  }

  const db = getDb();

  try {
    await createStoreSettingsRepository(db).update({
      storeName,
      supportEmail,
      defaultDownloadLimit,
      defaultStampDownloads,
    });

    await audit(db).record({
      actor: { id: staff.id, email: staff.email, role: staff.role },
      action: 'settings.updated',
      subject: { type: 'store', id: 'settings' },
      summary: 'Changed the store settings',
      details: {
        storeName,
        supportEmail,
        defaultDownloadLimit,
        defaultStampDownloads,
      },
    });

    /*
     * Both paths: the settings screen itself, and the New workbook
     * screen, which reads the two defaults above and would otherwise
     * keep serving the old ones from the cache.
     */
    revalidatePath('/admin/settings');
    revalidatePath('/admin/products/new');
    return { done: 'Settings saved.' };
  } catch {
    return { error: 'Could not save the settings.' };
  }
}
