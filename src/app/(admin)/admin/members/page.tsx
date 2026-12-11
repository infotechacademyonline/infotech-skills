/**
 * (admin)/admin/members/page.tsx
 * Find a customer, see what they own, give or take it away.
 *
 * The lookup is driven by a query string rather than component state so
 * that a support conversation can be handed over by pasting a URL, and
 * so the page survives a reload with the same member on screen.
 */
import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';
import { MemberActions } from '@/features/admin/member-actions';
import { members } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';

export const metadata: Metadata = { title: 'Members' };
export const dynamic = 'force-dynamic';

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  /* The check that matters, beside the data it protects - not in the
     layout, which does not control whether this renders. */
  await requireStaff();

  const { email } = await searchParams;
  const wanted = email?.trim() ?? '';
  const member = wanted === '' ? null : await members().lookup(wanted);

  return (
    <>
      <h1 className="text-fg mb-2 text-2xl font-bold tracking-tight">
        Members
      </h1>
      <p className="text-fg-muted mb-6 text-sm">
        Look someone up by their full email address. Partial search is
        deliberately not offered — support is always given the address, and
        browsing customers is not the job.
      </p>

      <form method="get" className="mb-8 flex flex-wrap items-end gap-2">
        <label className="flex-1 text-sm">
          <span className="text-fg mb-1 block font-medium">Email address</span>
          <input
            type="email"
            name="email"
            defaultValue={wanted}
            placeholder="customer@example.com"
            className="border-border bg-surface text-fg w-full rounded-md border px-3 py-2 text-sm"
          />
        </label>
        <button
          type="submit"
          className="bg-accent text-accent-fg rounded-md px-4 py-2 text-sm font-medium"
        >
          Look up
        </button>
      </form>

      {wanted !== '' && !member && (
        <Card className="p-6">
          <p className="text-fg text-sm font-semibold">No account found</p>
          <p className="text-fg-muted mt-1 text-xs">
            Nothing is registered to {wanted}. Check for a typo, or a second
            address — people buy with one and ask from another.
          </p>
        </Card>
      )}

      {member && (
        <>
          <Card className="mb-4 p-5">
            <p className="text-fg text-sm font-semibold">{member.name}</p>
            <p className="text-fg-muted mt-1 text-xs">
              {member.email} · {member.role} · joined{' '}
              {when.format(member.createdAt)}
              {!member.emailVerified && ' · email NOT verified'}
            </p>
          </Card>

          <h2 className="text-fg mb-2 text-sm font-semibold">
            What they can reach
          </h2>

          {member.entitlements.length === 0 ? (
            <Card className="mb-6 p-5">
              <p className="text-fg-muted text-xs">
                Nothing yet. If they have paid, the order may have failed after
                payment — check the audit log and the orders table before
                granting by hand.
              </p>
            </Card>
          ) : (
            <ul className="mb-6 flex list-none flex-col gap-2 p-0">
              {member.entitlements.map((entitlement) => (
                <li key={entitlement.id}>
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <p className="text-fg text-sm font-medium">
                        {entitlement.productTitle}
                      </p>
                      <p className="text-fg-muted mt-0.5 text-xs">
                        {entitlement.access} · {entitlement.source} · since{' '}
                        {when.format(entitlement.createdAt)}
                      </p>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}

          <MemberActions email={member.email} />
        </>
      )}
    </>
  );
}
