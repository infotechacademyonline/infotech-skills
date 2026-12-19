/**
 * /admin/settings
 * How the store runs.
 *
 * Admin and above. The guard here is the second of two - the action
 * behind the form checks again - because a page that merely hides a
 * control is not a permission, and an editor posting the form directly
 * has to be refused by something that runs on the server.
 */

import { desc, eq, inArray, sql } from 'drizzle-orm';
import type { Metadata } from 'next';
import { getDb } from '@/db';
import { sessions, users } from '@/db/schema';
import {
  AdminSettingsPage,
  type SettingsStaffRow,
} from '@/features/admin/components/admin-settings-page';
import { requireAdmin } from '@/features/admin/server/guard';
import { createPlansRepository } from '@/features/admin/server/plans';
import { createStoreSettingsRepository } from '@/features/admin/server/settings';
import { env } from '@/lib/env';

/* Just the leaf; the admin layout adds "· Staff · Infotech Skills". */
export const metadata: Metadata = { title: 'Settings' };

/**
 * Staff, with the last time each was seen.
 *
 * A left join rather than a second query per person: the staff list is
 * short, but one query that returns the whole table beats N+1 even at
 * ten rows, and this is the shape it would need anyway once the team
 * grows.
 */
async function listStaffWithLastSeen(
  db: ReturnType<typeof getDb>,
): Promise<Omit<SettingsStaffRow, 'isYou'>[]> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      lastSeenAt: sql<Date | null>`max(${sessions.updatedAt})`,
    })
    .from(users)
    .leftJoin(sessions, eq(sessions.userId, users.id))
    .where(inArray(users.role, ['support', 'editor', 'admin', 'owner']))
    .groupBy(users.id, users.name, users.email, users.role)
    .orderBy(desc(sql`max(${sessions.updatedAt})`));

  return rows;
}

export default async function SettingsRoute() {
  const staff = await requireAdmin();
  const db = getDb();

  const planRepository = createPlansRepository(db);

  const [settings, team, plans, unpricedPlans] = await Promise.all([
    createStoreSettingsRepository(db).get(),
    listStaffWithLastSeen(db),
    planRepository.list(),
    planRepository.listUnpriced(),
  ]);

  /*
   * Which Stripe the deployment is talking to, worked out from the key
   * rather than stored. A stored "mode" would be a second source of
   * truth that could disagree with the key actually in use, which is
   * the one thing nobody wants to be wrong about money.
   *
   * Only the prefix is read, never the key itself, and nothing about it
   * reaches the browser beyond these two booleans.
   */
  const secret = env.STRIPE_SECRET_KEY ?? '';
  const stripe = {
    connected: secret.length > 0,
    mode: secret.startsWith('sk_live')
      ? ('live' as const)
      : secret.startsWith('sk_test')
        ? ('test' as const)
        : ('unknown' as const),
  };

  return (
    <AdminSettingsPage
      data={{
        settings,
        siteUrl: env.NEXT_PUBLIC_SITE_URL,
        stripe,
        plans,
        unpricedPlans,
        staff: team.map((person) => ({
          ...person,
          lastSeenAt: person.lastSeenAt ? new Date(person.lastSeenAt) : null,
          isYou: person.id === staff.id,
        })),
      }}
    />
  );
}
