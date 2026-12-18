'use server';

/**
 * profile-actions.ts
 * The three saves on the My profile screen.
 * Called by: src/features/admin/components/admin-profile-page.tsx.
 *
 * None of these takes a user id. Every one reads it from the session,
 * so "can I edit this person?" is not a question any of them has to
 * answer - a staff member posting somebody else's id changes nothing,
 * because the id in the form is never read.
 */

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import {
  APPEARANCE_PREFERENCES,
  type AppearancePreference,
} from '@/db/schema/auth';
import { audit } from '@/features/audit/server';
import type { AdminFormState } from './actions';
import { requireStaff } from './server/guard';
import { createAdminProfileRepository, displayName } from './server/profile';

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** A checkbox is absent from the form data when it is off, not "false". */
function checked(formData: FormData, name: string): boolean {
  return formData.get(name) !== null;
}

/**
 * Names and time zone.
 *
 * The time zone is validated against the list the runtime itself knows
 * rather than a list kept here. A zone this machine cannot resolve
 * would format every time on the screen as an exception, and the
 * tz database changes more often than most people expect - Egypt
 * brought back summer time in 2023, and a hand-kept list would have
 * been wrong from that day.
 */
export async function savePersonalDetailsAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireStaff();

  const firstName = text(formData.get('firstName'));
  const lastName = text(formData.get('lastName'));
  const timeZoneInput = text(formData.get('timeZone'));

  if (!firstName && !lastName) {
    return { error: 'Add a first or last name, so people know who you are.' };
  }

  if (firstName.length > 80 || lastName.length > 80) {
    return { error: 'That name is too long for the box it has to fit in.' };
  }

  let timeZone: string | null = null;
  if (timeZoneInput) {
    if (!Intl.supportedValuesOf('timeZone').includes(timeZoneInput)) {
      return { error: 'That time zone is not one this store recognises.' };
    }
    timeZone = timeZoneInput;
  }

  const db = getDb();
  const repository = createAdminProfileRepository(db);

  try {
    await repository.updatePersonalDetails(staff.id, {
      firstName,
      lastName,
      timeZone,
    });

    await audit(db).record({
      actor: { id: staff.id, email: staff.email, role: staff.role },
      action: 'profile.updated',
      subject: { type: 'user', id: staff.id },
      summary: `Updated their own profile`,
      details: { name: displayName(firstName, lastName), timeZone },
    });

    revalidatePath('/admin/profile');
    return { done: 'Your details were saved.' };
  } catch {
    return { error: 'Could not save your details.' };
  }
}

/**
 * The "Email me when…" switches.
 *
 * Saved as a set rather than one at a time. The form posts all five on
 * every change, so a switch that failed to save cannot leave the screen
 * disagreeing with the database about the other four.
 */
export async function saveNotificationsAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireStaff();
  const db = getDb();

  try {
    await createAdminProfileRepository(db).updateNotifications(staff.id, {
      orderPaid: checked(formData, 'orderPaid'),
      paymentFailed: checked(formData, 'paymentFailed'),
      reviewPending: checked(formData, 'reviewPending'),
      refundRequested: checked(formData, 'refundRequested'),
      weeklySummary: checked(formData, 'weeklySummary'),
    });

    revalidatePath('/admin/profile');
    return { done: 'Saved.' };
  } catch {
    return { error: 'Could not save which emails you want.' };
  }
}

export async function saveAppearanceAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireStaff();
  const value = text(formData.get('appearance'));

  if (!APPEARANCE_PREFERENCES.includes(value as AppearancePreference)) {
    return { error: 'That is not one of the three choices.' };
  }

  const db = getDb();

  try {
    await createAdminProfileRepository(db).updateAppearance(
      staff.id,
      value as AppearancePreference,
    );
    revalidatePath('/admin/profile');
    return { done: 'Saved.' };
  } catch {
    return { error: 'Could not save how the admin looks.' };
  }
}
