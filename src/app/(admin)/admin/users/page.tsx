/**
 * (admin)/admin/users/page.tsx
 * Customers and staff, and the one person somebody has opened.
 *
 * The page staff land on when a customer writes in. Everything on the
 * panel answers a question support actually gets asked: what do they
 * own, did their payment work, and can they still download it.
 */

import { UsersRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Avatar, displayNameOf } from '@/components/ui/avatar';
import { getDb } from '@/db';
import {
  EmptyState,
  FilterTabs,
  PageHead,
  Pager,
} from '@/features/admin/components/page-chrome';
import { PersonPanel } from '@/features/admin/components/person-panel';
import { requireStaff } from '@/features/admin/server/guard';
import {
  type PeopleView,
  readPeople,
  readPeopleCounts,
  readPerson,
} from '@/features/admin/server/people-board';
import { roleAtLeast } from '@/features/auth/roles';

export const metadata: Metadata = { title: 'Users' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 12;
const ZONE = 'Africa/Lagos';

const VIEWS: Record<PeopleView, string> = {
  all: 'All users',
  staff: 'Staff & roles',
};

function isView(value: unknown): value is PeopleView {
  return typeof value === 'string' && value in VIEWS;
}

const ACCESS: Record<string, { label: string; className: string }> = {
  buyer: { label: 'Buyer', className: 'bg-success/15 text-success' },
  free: { label: 'Free', className: 'bg-accent/15 text-accent' },
  payment_failed: {
    label: 'Payment failed',
    className: 'bg-warning/15 text-warning',
  },
  member: { label: 'Staff', className: 'bg-navy-900 text-on-navy' },
  none: { label: 'No items yet', className: 'bg-bg-sunken text-fg-muted' },
};

function money(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

function day(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: ZONE,
  }).format(date);
}

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();

  const params = await searchParams;
  const view: PeopleView = isView(params.view) ? params.view : 'all';
  const query = typeof params.q === 'string' ? params.q : '';
  const page = Math.max(1, Number(params.page) || 1);
  const openId = typeof params.person === 'string' ? params.person : null;

  const db = getDb();

  const [counts, listed, person] = await Promise.all([
    readPeopleCounts(db),
    readPeople(db, {
      view,
      query,
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
    }),
    openId ? readPerson(db, openId) : Promise.resolve(null),
  ]);

  function href(changes: Record<string, string | number | null>): string {
    const merged: Record<string, string | number | null> = {
      view: view === 'all' ? null : view,
      q: query || null,
      person: openId,
      page: page > 1 ? page : null,
      ...changes,
    };

    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value === null || value === '' || value === undefined) continue;
      if (key === 'page' && Number(value) <= 1) continue;
      next.set(key, String(value));
    }

    const search = next.toString();
    return search ? `/admin/users?${search}` : '/admin/users';
  }

  return (
    <>
      <PageHead
        eyebrow="People"
        title="Users"
        blurb="Customers and staff. Open anyone to see what they own and help them fast."
        actions={
          roleAtLeast(staff.role, 'admin') ? (
            <Link
              href="/admin/members"
              className="bg-accent text-fg-on-accent inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition-transform hover:-translate-y-0.5"
            >
              Invite staff
            </Link>
          ) : null
        }
      />

      {/*
        [min-w-0] A grid child is min-width:auto by default, so it grows
        to fit its widest content instead of letting an inner
        overflow-x-auto scroll. That one missing rule both stretched the
        dashboard past the viewport and clipped the last table column
        elsewhere. The class name carries the fix; this says why.
      */}
      <div className="grid items-start gap-5 xl:grid-cols-[1.9fr_1fr] [&>*]:min-w-0">
        <section className="border-border-default bg-bg-raised overflow-hidden rounded-2xl border shadow-sm">
          <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
            <FilterTabs
              label="Filter people"
              active={view}
              tabs={(Object.keys(VIEWS) as PeopleView[]).map((key) => ({
                key,
                label: VIEWS[key],
                count: counts[key],
                href: href({ view: key, page: 1 }),
              }))}
            />

            <search className="flex shrink-0 items-center gap-2">
              <form action="/admin/users" className="contents">
                {view === 'all' ? null : (
                  <input type="hidden" name="view" value={view} />
                )}
                <input
                  type="search"
                  name="q"
                  defaultValue={query}
                  placeholder="Name or email"
                  aria-label="Search people by name or email"
                  className="border-border-default bg-bg focus:border-accent min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm outline-none lg:w-56 lg:flex-none"
                />
                <button
                  type="submit"
                  className="border-border-default text-fg hover:border-accent hover:text-accent shrink-0 rounded-xl border px-3 py-2 text-sm font-medium transition-colors"
                >
                  Search
                </button>
              </form>

              {/*
                A way back out. Without it the only route to the full
                list is editing the address bar, and a search that
                cannot be undone reads as a list that lost people.
              */}
              {query ? (
                <Link
                  href={href({ q: null, page: 1 })}
                  className="text-fg-muted hover:text-fg shrink-0 rounded-xl px-2 py-2 text-sm underline-offset-4 hover:underline"
                >
                  Clear
                </Link>
              ) : null}
            </search>
          </div>

          {listed.rows.length === 0 ? (
            <div className="p-4 pt-0">
              <EmptyState
                icon={<UsersRound className="size-5" />}
                title={query ? `Nobody matches “${query}”` : 'Nobody here yet'}
                blurb={
                  query
                    ? 'Try part of the email address instead.'
                    : 'People appear here when they create an account.'
                }
              />
            </div>
          ) : (
            <>
              {/*
                Scrollable, not clipped. The section around this had
                overflow-hidden, which cut the Joined column off at the
                edge with no way to reach it - the data was rendered and
                simply could not be read.
              */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] table-fixed border-collapse text-sm">
                  <caption className="sr-only">People, newest first</caption>
                  {/*
                    Fixed layout with stated widths. Left to itself the
                    table sizes to its content, and one long unbroken
                    email address widens the first column until the last
                    one is pushed off the edge - which is what was
                    happening even with room to spare.
                  */}
                  <colgroup>
                    <col />
                    <col className="w-[9.5rem]" />
                    <col className="w-[6.5rem]" />
                    <col className="w-[6rem]" />
                  </colgroup>
                  <thead>
                    <tr className="border-border-default border-b">
                      <th
                        scope="col"
                        className="text-fg-muted px-5 py-3 text-left font-medium"
                      >
                        Customer
                      </th>
                      <th
                        scope="col"
                        className="text-fg-muted px-3 py-3 text-left font-medium"
                      >
                        Access
                      </th>
                      <th
                        scope="col"
                        className="text-fg-muted px-3 py-3 text-right font-medium"
                      >
                        Spent
                      </th>
                      <th
                        scope="col"
                        className="text-fg-muted px-5 py-3 text-right font-medium"
                      >
                        Joined
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {listed.rows.map((row) => {
                      const tone = ACCESS[row.access] ?? ACCESS.none;

                      return (
                        <tr
                          key={row.id}
                          className={`border-border-default border-b last:border-0 ${
                            row.id === openId ? 'bg-accent-subtle' : ''
                          }`}
                        >
                          <td className="px-5 py-3">
                            <Link
                              href={href({ person: row.id })}
                              className="flex items-center gap-3"
                            >
                              <Avatar
                                name={row.name}
                                email={row.email}
                                size="sm"
                              />
                              <span className="min-w-0">
                                <span className="text-fg block truncate font-semibold">
                                  {displayNameOf(row.name, row.email)}
                                </span>
                                {/*
                                Only when it adds something. Most
                                accounts have no name, so the line above
                                is already the address and printing it
                                twice just makes the row taller.
                              */}
                                {displayNameOf(row.name, row.email) ===
                                row.email ? null : (
                                  <span className="text-fg-muted block truncate text-xs">
                                    {row.email}
                                  </span>
                                )}
                              </span>
                            </Link>
                          </td>

                          <td className="px-3 py-3">
                            <span
                              className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${tone?.className}`}
                            >
                              {tone?.label}
                              {row.access === 'buyer' && row.ownedCount > 0
                                ? ` · ${row.ownedCount}`
                                : ''}
                            </span>
                          </td>

                          <td className="text-fg px-3 py-3 text-right font-semibold whitespace-nowrap">
                            {money(row.spentCents)}
                          </td>

                          <td className="text-fg-subtle px-5 py-3 text-right text-xs whitespace-nowrap">
                            {day(row.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <Pager
                noun="people"
                one="person"
                shown={listed.rows.length}
                total={listed.total}
                previousHref={page > 1 ? href({ page: page - 1 }) : null}
                nextHref={
                  page * PER_PAGE < listed.total
                    ? href({ page: page + 1 })
                    : null
                }
              />
            </>
          )}
        </section>

        {person ? (
          <PersonPanel
            canManage={roleAtLeast(staff.role, 'admin')}
            person={{
              id: person.id,
              name: person.name,
              email: person.email,
              role: person.role,
              emailVerified: person.emailVerified,
              joined: day(person.createdAt),
              spentLabel: money(person.spentCents),
              ownedCount: person.ownedCount,
              downloadsUsed: person.downloadsUsed,
              downloadLimit: person.downloadLimit,
              owned: person.owned.map((item) => ({
                title: item.title,
                slug: item.slug,
                boughtAt: item.boughtAt ? day(item.boughtAt) : null,
              })),
            }}
          />
        ) : (
          <aside className="border-border-default bg-bg-raised hidden rounded-2xl border p-5 shadow-sm xl:block">
            <h2 className="text-fg font-semibold">Open somebody</h2>
            <p className="text-fg-muted mt-2 text-sm">
              Pick a person on the left to see what they own, what they have
              spent, and how much of their download allowance is gone.
            </p>
          </aside>
        )}
      </div>
    </>
  );
}
