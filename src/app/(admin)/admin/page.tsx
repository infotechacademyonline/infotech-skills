/**
 * (admin)/admin/page.tsx
 * What a member of staff can do, and honestly what they cannot yet.
 */
import { ScrollText, Users } from 'lucide-react';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { requireStaff } from '@/features/admin/server/guard';

export const dynamic = 'force-dynamic';

export default async function AdminOverviewPage() {
  /* Checked here, not only in the layout. See features/admin/server/guard. */
  const staff = await requireStaff();

  return (
    <>
      <h1 className="text-fg mb-2 text-2xl font-bold tracking-tight">
        Staff tools
      </h1>
      <p className="text-fg-muted mb-8 text-sm">
        Signed in as {staff.email}, with the {staff.role} role.
      </p>

      <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
        <li>
          <Link href="/admin/members" className="block">
            <Card className="hover:border-accent flex items-start gap-3 p-5 transition-colors">
              <span className="bg-accent-subtle text-accent grid size-9 shrink-0 place-items-center rounded-md">
                <Users className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-fg text-sm font-semibold">Members</p>
                <p className="text-fg-muted mt-1 text-xs">
                  Look someone up, see what they own, grant or revoke it.
                </p>
              </div>
            </Card>
          </Link>
        </li>

        <li>
          <Link href="/admin/audit" className="block">
            <Card className="hover:border-accent flex items-start gap-3 p-5 transition-colors">
              <span className="bg-accent-subtle text-accent grid size-9 shrink-0 place-items-center rounded-md">
                <ScrollText className="size-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-fg text-sm font-semibold">Audit log</p>
                <p className="text-fg-muted mt-1 text-xs">
                  Everything staff have done, oldest entries kept for good.
                </p>
              </div>
            </Card>
          </Link>
        </li>
      </ul>

      {/*
        Said plainly rather than left to be discovered. Someone handed this
        panel needs to know which jobs still mean asking an engineer, and
        a panel that hints at buttons it does not have wastes their time.
      */}
      <Card className="mt-8 p-5">
        <p className="text-fg text-sm font-semibold">Not here yet</p>
        <p className="text-fg-muted mt-1 text-xs">
          Writing product copy, setting prices and uploading a new workbook file
          are still done from a terminal. Publishing a file is{' '}
          <code>pnpm workbook:publish</code>
          {'; '}the rest is SQL. Each one lands here as it is built, and each
          writes to the audit log.
        </p>
      </Card>
    </>
  );
}
