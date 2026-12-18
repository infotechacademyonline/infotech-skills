/**
 * /admin/profile
 * The signed-in staff member's own profile.
 *
 * Everything here is about the person making the request: the guard
 * returns them, and each read below is keyed on that id rather than on
 * anything the URL could carry. There is deliberately no /admin/profile
 * /[id] - editing somebody else is a different screen with a different
 * permission, and it lives under Users.
 */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getDb } from '@/db';
import type { AuditEventRow } from '@/db/schema/audit';
import {
  AdminProfilePage,
  type ProfileActivity,
} from '@/features/admin/components/admin-profile-page';
import { requireStaff } from '@/features/admin/server/guard';
import { createAdminProfileRepository } from '@/features/admin/server/profile';
import { audit } from '@/features/audit/server';
import { sessions as sessionsService } from '@/features/auth/server/sessions';

/* Just the leaf. The admin layout wraps it in "· Staff · Infotech
   Skills", and spelling the whole thing out here printed that twice. */
export const metadata: Metadata = { title: 'My profile' };

export default async function ProfileRoute() {
  const staff = await requireStaff();
  const db = getDb();

  /*
   * The profile, this person's live sessions, and the last few things
   * they changed - fetched together rather than one after another,
   * because none of the three needs anything from the others.
   */
  const [profile, activeSessions, recent] = await Promise.all([
    createAdminProfileRepository(db).get(staff.id),
    sessionsService().listForUser(staff.id),
    audit(db).list({ actorId: staff.id, limit: 3 }),
  ]);

  /*
   * The guard proved the session is valid, so a missing row here means
   * the account was deleted between the two reads. Rare, and not
   * something to render half a page for.
   */
  if (!profile) notFound();

  const activity: ProfileActivity[] = (recent.events as AuditEventRow[]).map(
    (event) => ({
      id: event.id,
      summary: event.summary,
      at: event.createdAt,
    }),
  );

  return (
    <AdminProfilePage
      profile={profile}
      sessions={activeSessions}
      activity={activity}
      timeZones={Intl.supportedValuesOf('timeZone')}
    />
  );
}
