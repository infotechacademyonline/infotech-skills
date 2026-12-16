import 'server-only';

import { notFound, redirect } from 'next/navigation';
import { canUseAdminPanel, roleAtLeast } from '@/features/auth/roles';
import {
  type CurrentUser,
  getCurrentUser,
} from '@/features/auth/server/session';

/**
 * guard.ts
 * The one check every admin page and every admin read must pass.
 * Called by: the admin layout, every page under /admin, and the admin
 * data helpers below it.
 *
 * Why this is not simply done once in the layout
 * ----------------------------------------------
 * Because Next's own documentation says it would not work. From
 * `node_modules/next/dist/docs/01-app/02-guides/authentication.md`:
 *
 *   "A layout also does not control whether the rest of the route
 *    renders. Route segments and parallel route slots are rendered by
 *    the router, so a layout that hides or swaps them does not stop
 *    them from running or from appearing in the RSC Payload."
 *
 * And separately, layouts do not re-render on client-side navigation, so
 * a session checked when the panel was opened is not checked again when
 * someone moves from one admin page to the next.
 *
 * A layout that renders a padlock over a page whose data is already in
 * the payload is theatre. So the check lives HERE and is called by each
 * page and by each read - "close to your data source", exactly as the
 * guide says. The layout calls it too, but only so the chrome knows who
 * it is drawing for.
 */

/**
 * The signed-in member of staff, or no page at all.
 *
 * A signed-out visitor is sent to the staff sign-in page - they may well be
 * allowed, they just have not proved it - and a signed-in customer
 * a 404 rather than a 403, because "forbidden" tells them the page is
 * there. Neither decision is made here; this names the minimum role and
 * lets that helper do what it already does well.
 */
export async function requireStaff(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/admin/sign-in?returnTo=%2Fadmin%2Fdashboard');
  if (!canUseAdminPanel(user.role)) notFound();
  return user;
}

/**
 * The same, but for things that move money.
 *
 * `support` runs the panel because remediation is what support is for.
 * Refunding is not remediation: it takes money out of the business, it
 * cannot be undone from here, and it is the one action where a mistake
 * costs real pounds rather than an apology. So it is `admin` and above,
 * and the line is drawn here rather than argued about at each call
 * site.
 */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireStaff();
  if (!roleAtLeast(user.role, 'admin')) notFound();
  return user;
}

/**
 * For changing the catalogue.
 *
 * `editor` is the role that owns what the shop sells and what it ships,
 * and until now it meant something only on the publish CLI. Putting a
 * product on sale, taking it off, and deciding which file a buyer
 * receives all belong to the same person, so they share one check.
 *
 * Support is deliberately left out. Support fixes individual customers;
 * nobody handling a ticket should be one misclick from unpublishing the
 * catalogue.
 */
export async function requireEditor(): Promise<CurrentUser> {
  const user = await requireStaff();
  if (!roleAtLeast(user.role, 'editor')) notFound();
  return user;
}
