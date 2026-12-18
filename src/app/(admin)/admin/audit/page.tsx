/**
 * (admin)/admin/audit/page.tsx
 * Who changed what, and when.
 *
 * The table behind this page is append-only and its triggers refuse
 * UPDATE and DELETE, so the screen offers no way to edit or remove an
 * entry - and no date filter either. A log people can carve up is one
 * where an awkward entry can be hidden by choosing the right view.
 */

import { ScrollText } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Avatar } from '@/components/ui/avatar';
import {
  EmptyState,
  PageHead,
  Pager,
} from '@/features/admin/components/page-chrome';
import { requireStaff } from '@/features/admin/server/guard';
import { type AuditEventRow, audit } from '@/features/audit/server';
import type { AuditCategory } from '@/features/audit/server/audit.repository';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 25;
const ZONE = 'Africa/Lagos';

const CATEGORIES: Record<AuditCategory, string> = {
  everything: 'Everything',
  staff: 'Staff only',
  payments: 'Payments',
  products: 'Products',
  signins: 'Sign-ins',
};

function isCategory(value: unknown): value is AuditCategory {
  return typeof value === 'string' && value in CATEGORIES;
}

/** Colour by what the entry did, so a refund never reads as routine. */
function actionTone(action: string): string {
  if (action.startsWith('order.refunded') || action.includes('revoked'))
    return 'bg-danger/10 text-danger';
  if (action.startsWith('order.')) return 'bg-success/10 text-success';
  if (action.includes('granted')) return 'bg-accent/10 text-accent';
  if (action.includes('signed_in') || action.includes('viewed_as'))
    return 'bg-warning/15 text-fg-on-warm';
  return 'bg-bg-sunken text-fg-muted';
}

function timeOf(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: ZONE,
  }).format(date);
}

function dateOf(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: ZONE,
  }).format(date);
}

function dayKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(date);
}

/**
 * Group the page's rows under day headings.
 *
 * Only the rows ON THIS PAGE. A heading that summarised a whole week
 * while showing twenty-five of its entries would be describing
 * something the reader cannot see.
 */
function groupByDay(
  events: AuditEventRow[],
): { heading: string; events: AuditEventRow[] }[] {
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000));
  const groups: { heading: string; events: AuditEventRow[] }[] = [];

  for (const event of events) {
    const key = dayKey(event.createdAt);
    const heading =
      key === today ? 'Today' : key === yesterday ? 'Yesterday' : key;
    const last = groups.at(-1);

    if (last && last.heading === heading) last.events.push(event);
    else groups.push({ heading, events: [event] });
  }

  return groups;
}

/**
 * Pull before/after pairs out of the details blob.
 *
 * The actions write `{ field: { from, to } }` where they can, which is
 * what makes a diff possible at all. Anything shaped differently is
 * shown as a plain value rather than guessed at.
 */
function changesOf(
  details: Record<string, unknown> | null,
): { field: string; from: string; to: string }[] {
  if (!details) return [];

  const out: { field: string; from: string; to: string }[] = [];

  for (const [field, value] of Object.entries(details)) {
    if (
      value !== null &&
      typeof value === 'object' &&
      'from' in value &&
      'to' in value
    ) {
      const pair = value as { from: unknown; to: unknown };
      out.push({
        field,
        from: JSON.stringify(pair.from) ?? 'null',
        to: JSON.stringify(pair.to) ?? 'null',
      });
    }
  }

  return out;
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();

  const params = await searchParams;
  const category: AuditCategory = isCategory(params.kind)
    ? params.kind
    : 'everything';
  const query = typeof params.q === 'string' ? params.q : '';
  const page = Math.max(1, Number(params.page) || 1);
  const openId = typeof params.entry === 'string' ? params.entry : null;

  const { events, total } = await audit().search({
    category,
    query,
    limit: PER_PAGE,
    offset: (page - 1) * PER_PAGE,
  });

  const open = openId
    ? (events.find((event) => event.id === openId) ?? null)
    : null;

  function href(changes: Record<string, string | number | null>): string {
    const merged: Record<string, string | number | null> = {
      kind: category === 'everything' ? null : category,
      q: query || null,
      entry: openId,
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
    return search ? `/admin/audit?${search}` : '/admin/audit';
  }

  const groups = groupByDay(events);

  return (
    <>
      <PageHead
        eyebrow="Security"
        title="Audit log"
        blurb="Who changed what, and when. Entries can never be edited or deleted."
        actions={
          <Link
            href="/api/admin/audit/export"
            prefetch={false}
            className="border-border-default text-fg hover:border-accent hover:text-accent inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors"
          >
            Export CSV
          </Link>
        }
      />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <search className="min-w-0 flex-1">
          <form action="/admin/audit">
            {category === 'everything' ? null : (
              <input type="hidden" name="kind" value={category} />
            )}
            <input
              type="search"
              name="q"
              defaultValue={query}
              placeholder="Item, order ID or request ref"
              aria-label="Search the audit log"
              className="border-border-default bg-bg-raised focus:border-accent w-full rounded-xl border px-4 py-2.5 text-sm outline-none"
            />
          </form>
        </search>

        <nav aria-label="Entry type" className="flex flex-wrap gap-2">
          {(Object.keys(CATEGORIES) as AuditCategory[]).map((key) => {
            const current = key === category;

            return (
              <Link
                key={key}
                href={href({ kind: key, page: 1 })}
                aria-current={current ? 'true' : undefined}
                className={
                  current
                    ? 'bg-navy-900 text-on-navy rounded-xl px-4 py-2.5 text-sm font-semibold'
                    : 'border-border-default bg-bg-raised text-fg hover:border-accent rounded-xl border px-4 py-2.5 text-sm transition-colors'
                }
              >
                {CATEGORIES[key]}
              </Link>
            );
          })}
        </nav>
      </div>

      {/*
        [min-w-0] A grid child is min-width:auto by default, so it grows
        to fit its widest content instead of letting an inner
        overflow-x-auto scroll. That one missing rule both stretched the
        dashboard past the viewport and clipped the last table column
        elsewhere. The class name carries the fix; this says why.
      */}
      <div className="grid items-start gap-5 xl:grid-cols-[1.9fr_1fr] [&>*]:min-w-0">
        <section className="border-border-default bg-bg-raised overflow-hidden rounded-2xl border shadow-sm">
          {events.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<ScrollText className="size-5" />}
                title={
                  query ? `Nothing matches “${query}”` : 'Nothing recorded yet'
                }
                blurb={
                  query
                    ? 'Try an order reference, an email address, or part of an action name.'
                    : 'Every staff change and every payment lands here as it happens.'
                }
              />
            </div>
          ) : (
            <>
              {groups.map((group) => (
                <div key={group.heading}>
                  <p className="bg-bg-sunken text-fg-muted px-5 py-2 text-[10px] font-semibold tracking-[0.18em] uppercase">
                    {group.heading}
                  </p>

                  <ul className="list-none p-0">
                    {group.events.map((event) => (
                      <li
                        key={event.id}
                        className={`border-border-default border-b last:border-0 ${
                          event.id === openId ? 'bg-accent-subtle' : ''
                        }`}
                      >
                        <Link
                          href={href({ entry: event.id })}
                          className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3"
                        >
                          <span className="text-fg-subtle w-12 shrink-0 font-mono text-xs">
                            {group.heading === 'Today'
                              ? timeOf(event.createdAt)
                              : dateOf(event.createdAt)}
                          </span>

                          <span className="flex min-w-0 shrink-0 items-center gap-2">
                            <Avatar
                              name={null}
                              email={event.actorEmail}
                              size="sm"
                            />
                            <span className="min-w-0">
                              <span className="text-fg block truncate text-sm">
                                {event.actorEmail}
                              </span>
                              {/*
                                The email is COPIED onto the row rather
                                than joined from users, precisely so the
                                record outlives the person. Saying so
                                here stops the next reader assuming the
                                row is broken.
                              */}
                              {event.actorId === null ? (
                                <span className="text-fg-subtle block text-xs">
                                  account since deleted
                                </span>
                              ) : null}
                            </span>
                          </span>

                          <span
                            className={`shrink-0 rounded px-2 py-1 font-mono text-[11px] ${actionTone(event.action)}`}
                          >
                            {event.action}
                          </span>

                          <span className="text-fg-muted min-w-0 flex-1 truncate text-sm">
                            {event.summary}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <Pager
                noun="entries"
                one="entry"
                shown={events.length}
                total={total}
                previousHref={page > 1 ? href({ page: page - 1 }) : null}
                nextHref={
                  page * PER_PAGE < total ? href({ page: page + 1 }) : null
                }
              />
            </>
          )}
        </section>

        {open ? (
          <aside className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <span
              className={`inline-block rounded px-2 py-1 font-mono text-[11px] ${actionTone(open.action)}`}
            >
              {open.action}
            </span>

            <h2 className="text-fg mt-3 text-lg font-bold tracking-tight">
              {open.summary}
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              {new Intl.DateTimeFormat('en-GB', {
                dateStyle: 'long',
                timeStyle: 'short',
                timeZone: ZONE,
              }).format(open.createdAt)}
            </p>

            <dl className="mt-4 text-sm">
              <Line label="Changed by">
                {open.actorEmail} · {open.actorRole}
                {open.actorId === null ? ' · account since deleted' : ''}
              </Line>
              <Line label="Subject">
                {open.subjectType} · {open.subjectId.slice(0, 12)}…
              </Line>
              <Line label="Entry ref">
                <span className="font-mono text-xs">
                  {open.id.slice(0, 8)}…{open.id.slice(-4)}
                </span>
              </Line>
            </dl>

            {changesOf(open.details).length > 0 ? (
              <div className="bg-navy-900 mt-4 rounded-2xl p-4">
                <p className="text-on-navy-subtle text-[10px] font-semibold tracking-[0.18em] uppercase">
                  What changed
                </p>

                {changesOf(open.details).map((change) => (
                  <div key={change.field} className="mt-3">
                    <p className="text-on-navy font-mono text-xs">
                      {change.field}
                    </p>
                    <p className="bg-danger/20 text-danger mt-1 rounded px-2 py-1 font-mono text-xs">
                      − {change.from}
                    </p>
                    <p className="bg-success/20 text-success mt-1 rounded px-2 py-1 font-mono text-xs">
                      + {change.to}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="border-border-default text-fg-muted mt-4 rounded-xl border border-dashed px-3 py-4 text-center text-sm">
                This entry recorded no before-and-after values.
              </p>
            )}

            <p className="text-fg-subtle mt-4 text-xs">
              Customers see the entry ref in error messages, so support can find
              the exact entry.
            </p>
          </aside>
        ) : (
          <aside className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <h2 className="text-fg font-semibold">Open an entry</h2>
            <p className="text-fg-muted mt-2 text-sm">
              Pick a line on the left to see who made the change, what it
              affected, and the values before and after.
            </p>
          </aside>
        )}
      </div>
    </>
  );
}

function Line({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border-default flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b py-2 last:border-0">
      <dt className="text-fg-muted shrink-0">{label}</dt>
      {/*
        Wrapped, not truncated. Who made a change is the whole point of
        the entry, and "zz-aud-actor@example.test · edito…" answers it
        only if you already knew the answer.
      */}
      <dd className="text-fg min-w-0 text-right font-medium break-all">
        {children}
      </dd>
    </div>
  );
}
