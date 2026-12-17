/**
 * (admin)/admin/users/page.tsx
 * The customer and staff directory for the admin workspace.
 *
 * The old Members screen required an exact email before it showed anything.
 * Users need a proper directory: search by name or email, then open one
 * account to inspect access, change a permitted role, or grant/revoke access.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { MemberActions } from '@/features/admin/member-actions';
import { assignableRoles } from '@/features/admin/role-change';
import { RoleControl } from '@/features/admin/role-control';
import { users } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import { isUserRole, USER_ROLES } from '@/features/auth/roles';

export const metadata: Metadata = { title: 'Users' };
export const dynamic = 'force-dynamic';

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; email?: string }>;
}) {
  const staff = await requireStaff();
  const params = await searchParams;
  const query = params.q?.trim() ?? '';
  const email = params.email?.trim() ?? '';
  const directory = await users().listUsers({ query, limit: 50 });
  const selected = email === '' ? null : await users().lookup(email);
  const ownerCount = selected ? await users().countOwners() : 0;

  const roleChoices =
    selected && isUserRole(selected.role) && isUserRole(staff.role)
      ? assignableRoles(
          { id: staff.id, role: staff.role },
          { id: selected.id, role: selected.role },
          ownerCount,
          USER_ROLES,
        )
      : [];

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-accent text-[11px] font-semibold tracking-[0.18em] uppercase">
            Account directory
          </p>
          <h1 className="text-fg mt-1 text-2xl font-bold tracking-tight">
            Users
          </h1>
          <p className="text-fg-muted mt-1 max-w-2xl text-sm">
            Find customers and staff, review what they can access, and resolve
            account issues without leaving the admin workspace.
          </p>
        </div>
        <span className="bg-accent-subtle text-accent rounded-full px-3 py-1 text-xs font-medium">
          {directory.length} shown · max 50
        </span>
      </div>

      <form method="get" className="mb-6 flex flex-wrap items-end gap-2">
        <label className="min-w-64 flex-1 text-sm">
          <span className="text-fg mb-1 block font-medium">Search users</span>
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Name or email address"
            className="border-border bg-surface text-fg w-full rounded-md border px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          className="bg-accent text-accent-fg rounded-md px-4 py-2 text-sm font-medium"
        >
          Search
        </button>
        {query !== '' && (
          <Link
            href="/admin/users"
            className="text-fg-muted border-border rounded-md border px-4 py-2 text-sm"
          >
            Clear
          </Link>
        )}
      </form>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.8fr)]">
        <Card className="overflow-hidden p-0">
          <div className="border-border-default flex items-center justify-between border-b px-5 py-4">
            <div>
              <h2 className="text-fg text-sm font-semibold">All users</h2>
              <p className="text-fg-muted mt-0.5 text-xs">
                Newest accounts first. Select one to inspect access.
              </p>
            </div>
          </div>

          {directory.length === 0 ? (
            <div className="p-6">
              <p className="text-fg text-sm font-semibold">No users found</p>
              <p className="text-fg-muted mt-1 text-xs">
                Try a different name or email address.
              </p>
            </div>
          ) : (
            <ul className="divide-border-default divide-y">
              {directory.map((user) => (
                <li key={user.id}>
                  <Link
                    href={`/admin/users?email=${encodeURIComponent(user.email)}`}
                    className="hover:bg-bg-sunken flex items-center justify-between gap-4 px-5 py-4 transition-colors"
                  >
                    <span className="min-w-0">
                      <span className="text-fg block truncate text-sm font-medium">
                        {user.name || 'Unnamed user'}
                      </span>
                      <span className="text-fg-muted mt-0.5 block truncate text-xs">
                        {user.email}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="bg-bg-sunken text-fg rounded-full px-2 py-0.5 text-[11px] font-medium">
                        {user.role}
                      </span>
                      <span className="text-fg-subtle text-[11px]">
                        {user.emailVerified ? 'Verified' : 'Unverified'}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div>
          {email !== '' && !selected && (
            <Card className="p-6">
              <p className="text-fg text-sm font-semibold">User not found</p>
              <p className="text-fg-muted mt-1 text-xs">
                Nothing is registered to {email}. Check the address or clear the
                selection.
              </p>
            </Card>
          )}

          {selected && (
            <>
              <Card className="mb-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-fg truncate text-base font-semibold">
                      {selected.name || 'Unnamed user'}
                    </p>
                    <p className="text-fg-muted mt-1 truncate text-xs">
                      {selected.email}
                    </p>
                  </div>
                  <span className="bg-accent-subtle text-accent rounded-full px-2 py-1 text-[11px] font-medium">
                    {selected.role}
                  </span>
                </div>
                <p className="text-fg-muted mt-4 text-xs">
                  Joined {when.format(selected.createdAt)} ·{' '}
                  {selected.emailVerified
                    ? 'email verified'
                    : 'email not verified'}
                </p>
              </Card>

              <h2 className="text-fg mb-2 text-sm font-semibold">
                Access and library
              </h2>
              {selected.entitlements.length === 0 ? (
                <Card className="mb-6 p-5">
                  <p className="text-fg-muted text-xs">
                    No active product access yet. Check Orders if they paid but
                    the entitlement did not arrive.
                  </p>
                </Card>
              ) : (
                <ul className="mb-6 flex list-none flex-col gap-2 p-0">
                  {selected.entitlements.map((entitlement) => (
                    <li key={entitlement.id}>
                      <Card className="p-4">
                        <p className="text-fg text-sm font-medium">
                          {entitlement.productTitle}
                        </p>
                        <p className="text-fg-muted mt-0.5 text-xs">
                          {entitlement.access} · {entitlement.source} · since{' '}
                          {when.format(entitlement.createdAt)}
                        </p>
                      </Card>
                    </li>
                  ))}
                </ul>
              )}

              <RoleControl
                email={selected.email}
                currentRole={selected.role}
                choices={roleChoices}
                reasonIfNone={reasonNoRoleChange({
                  isSelf: selected.id === staff.id,
                  memberRole: selected.role,
                  staffRole: staff.role,
                  ownerCount,
                })}
              />
              <MemberActions email={selected.email} />
            </>
          )}

          {email === '' && (
            <Card className="border-dashed p-6">
              <p className="text-fg text-sm font-semibold">
                Select a user to inspect the account
              </p>
              <p className="text-fg-muted mt-1 text-xs">
                You can review access, change an allowed staff role, or grant
                and revoke product access.
              </p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function reasonNoRoleChange(input: {
  isSelf: boolean;
  memberRole: string;
  staffRole: string;
  ownerCount: number;
}): string {
  if (input.isSelf) {
    return 'This is your own account. Ask another owner to change your role.';
  }

  if (input.memberRole === 'owner' && input.ownerCount <= 1) {
    return 'They are the only owner. Make somebody else an owner first.';
  }

  if (input.staffRole !== 'owner') {
    return `They are ${input.memberRole}, which is not below your own role. Only an owner can change that.`;
  }

  return 'There is nothing to change here.';
}
