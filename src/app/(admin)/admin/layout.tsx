/**
 * (admin)/admin/layout.tsx
 * The chrome around every staff page: the rail, the breadcrumb, and the
 * line that makes it impossible to forget whose name is on each change.
 *
 * This layout is NOT the security boundary, and the distinction matters
 * enough to write down. Next's own guide says a layout "does not control
 * whether the rest of the route renders" - the router renders the page
 * regardless, and its data can reach the RSC payload - and layouts do not
 * re-render on client-side navigation. So every page under here calls
 * `requireStaff()` for itself. The call below is only so the nav can show
 * who is signed in.
 *
 * The same non-re-rendering is why the nav and breadcrumb are client
 * components: a highlight computed here would stick to whichever page
 * was loaded first. Their DATA is still read here, on the server, and
 * handed down - nothing below fetches anything.
 */

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getDb } from '@/db';
import { AdminSidebar } from '@/features/admin/components/admin-sidebar';
import { AdminTopbar } from '@/features/admin/components/admin-topbar';
import { readNavCounts } from '@/features/admin/server/dashboard';
import { requireStaff } from '@/features/admin/server/guard';

export const metadata: Metadata = {
  title: { default: 'Staff', template: '%s · Staff · Infotech Skills' },
  /* Never indexed, and never followed. A staff area in a search index is
     a map of the store's soft underbelly drawn for strangers. */
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = 'force-dynamic';

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const staff = await requireStaff();
  const counts = await readNavCounts(getDb());

  /*
   * Read from the environment, not guessed from the hostname. A preview
   * deployment can carry a production-looking URL, and this badge is
   * exactly the thing somebody checks before refunding an order.
   */
  const storeIsLive = process.env.NODE_ENV === 'production';

  const hasAlerts =
    counts.productsNeedingFile > 0 ||
    counts.ordersNeedingLook > 0 ||
    counts.reviewsWaiting > 0;

  return (
    <div className="bg-bg-sunken min-h-dvh lg:flex">
      <AdminSidebar
        staff={{ name: staff.name, email: staff.email, role: staff.role }}
        counts={counts}
        storeIsLive={storeIsLive}
      />

      <div className="min-w-0 flex-1">
        <div className="mx-auto w-full max-w-[1200px] px-4 pb-10 sm:px-6">
          <AdminTopbar staffEmail={staff.email} hasAlerts={hasAlerts} />
          <main>{children}</main>
        </div>
      </div>
    </div>
  );
}
