/**
 * (admin)/admin/page.tsx
 * The staff dashboard: how the shop did, what needs a human, and what
 * just happened.
 *
 * Built to the supplied design, and the order of the page is the
 * design's argument: money at the top because it is what gets asked
 * about, then the two things that are actively broken, then the record
 * of what the shop and the team have been doing.
 *
 * EVERY FIGURE HERE IS READ FROM THE DATABASE. The design is populated
 * with a plausible shop - nine customers, an order numbered ISK-10486 -
 * and the temptation with a design like this is to hard-code the parts
 * that have no query behind them yet. A dashboard that is right about
 * four numbers and confidently wrong about a fifth is worse than one
 * that shows four, because nobody can tell which is which by looking.
 *
 * The window (7D/30D/90D/All) drives the revenue card, its chart, the
 * paid/failed pills and the new-customer count. It deliberately does NOT
 * drive "Needs your attention" or the catalogue: a workbook on sale with
 * no file behind it is broken today whichever window is selected, and
 * hiding it behind 7D would be a way to lose it.
 */

import { ArrowRight, ArrowUpRight, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Avatar, AvatarStack, displayNameOf } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { BarSeries } from '@/components/ui/chart';
import { SegmentedBar, SplitBar, segmentTone } from '@/components/ui/meter';
import { getDb } from '@/db';
import { attentionItems } from '@/features/admin/dashboard-math';
import { adminStats } from '@/features/admin/server';
import {
  readActivity,
  readCatalogueMix,
  readNewCustomers,
  readRecentOrders,
  readWindowCounts,
} from '@/features/admin/server/dashboard';
import { requireStaff } from '@/features/admin/server/guard';
import { formatCents } from '@/lib/money';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

/* ------------------------------------------------------------------ */
/* the window                                                          */
/* ------------------------------------------------------------------ */

/**
 * The four ranges on the toggle.
 *
 * "All" is capped at a year rather than being genuinely unbounded. A
 * chart of every day since the shop opened would be unreadable long
 * before it was slow, and the cap is the honest version of what the
 * button can usefully show.
 */
const RANGES = {
  '7d': { label: '7D', days: 7, words: 'the last 7 days' },
  '30d': { label: '30D', days: 30, words: 'the last 30 days' },
  '90d': { label: '90D', days: 90, words: 'the last 90 days' },
  all: { label: 'All', days: 365, words: 'the last year' },
} as const;

type RangeKey = keyof typeof RANGES;

function rangeFrom(value: string | string[] | undefined): RangeKey {
  const key = Array.isArray(value) ? value[0] : value;

  return key && key in RANGES ? (key as RangeKey) : '30d';
}

/* ------------------------------------------------------------------ */
/* formatting                                                          */
/* ------------------------------------------------------------------ */

/*
 * One timezone for the whole page, not the server's.
 *
 * "Good evening" and "Thursday, 17 December" are both answers to "what
 * time is it where this shop is". Left to the container's clock they
 * would answer "what time is it in whichever region AWS put us in",
 * which is how a dashboard ends up wishing somebody good evening over
 * breakfast.
 */
const ZONE = 'Africa/Lagos';

const longDate = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: ZONE,
});

const shortDay = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: ZONE,
});

const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: ZONE,
});

function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: ZONE,
    }).format(now),
  );

  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';

  return 'Good evening';
}

/** "2h ago", "3d ago". Short, because it sits in a narrow column. */
function ago(then: Date, now: Date): string {
  const seconds = Math.max(
    0,
    Math.round((now.getTime() - then.getTime()) / 1000),
  );

  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d ago`;

  return shortDay.format(then);
}

function dayLabel(iso: string): string {
  const parsed = new Date(`${iso}T12:00:00.000Z`);

  return Number.isNaN(parsed.getTime()) ? iso : shortDay.format(parsed);
}

/** The colour an order's status wears, matching the storefront's. */
function statusTone(
  status: string,
): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'paid') return 'success';
  if (status === 'failed' || status === 'refunded') return 'danger';
  if (status === 'partially_refunded') return 'warning';

  return 'neutral';
}

function statusWords(status: string, totalCents: number): string {
  /* A paid order for nothing is a free claim, and reads better as one. */
  if (status === 'paid' && totalCents === 0) return 'Free';
  if (status === 'partially_refunded') return 'Part refund';

  return status.charAt(0).toUpperCase() + status.slice(1);
}

/* ------------------------------------------------------------------ */
/* page                                                                */
/* ------------------------------------------------------------------ */

export default async function AdminOverviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /* Checked here, not only in the layout. See features/admin/server/guard. */
  const staff = await requireStaff();

  const params = await searchParams;
  const rangeKey = rangeFrom(params.range);
  const range = RANGES[rangeKey];

  const now = new Date();
  const since = new Date(now.getTime() - range.days * 24 * 60 * 60 * 1000);
  const db = getDb();

  /*
   * One round of seven queries rather than seven rounds of one. None
   * depends on another, so awaiting them in turn would add up seven
   * latencies for a page nobody is reading yet.
   */
  const [stats, series, counts, customers, mix, recent, activity] =
    await Promise.all([
      adminStats(db).read(),
      adminStats(db).series(now, range.days),
      readWindowCounts(db, since),
      readNewCustomers(db, since, 3),
      readCatalogueMix(db),
      readRecentOrders(db, 5),
      readActivity(db, 4),
    ]);

  /*
   * Revenue summed from the SAME series the chart draws, rather than
   * taken from stats. stats answers for a fixed thirty days; with 7D
   * selected the headline would disagree with the bars beneath it, and
   * the chart would be the one telling the truth.
   */
  const revenueCents = series.reduce((sum, point) => sum + point.cents, 0);
  const bars = series.map((point) => ({ day: point.day, value: point.cents }));

  const attention = attentionItems(stats.attention);
  const firstName = staff.name?.split(' ')[0] ?? 'there';
  const middle = series[Math.floor(series.length / 2)]?.day;
  const currency = stats.currency;

  const trackSegments = mix.tracks.map((track) => ({
    key: track.slug,
    label: track.name,
    value: track.count,
  }));

  return (
    <>
      {/* ---------------------------------------------------------- */}
      {/* greeting and range                                          */}
      {/* ---------------------------------------------------------- */}
      <div className="mb-6 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-accent text-sm font-semibold">
            {longDate.format(now)}
          </p>
          <h1 className="font-display text-fg mt-1 text-4xl font-bold tracking-tight sm:text-5xl">
            {greeting(now)}, {firstName}
          </h1>
          <p className="text-fg-muted mt-2 text-sm">
            Here is how the store did in {range.words}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/*
            Links, not buttons. The range belongs in the URL so a member
            of staff can send "look at 90D" to a colleague and have them
            see the same page, and so the back button means something.
          */}
          {/* <nav>, not a group of form controls: these are links between
              views of the same page, which is what navigation is. */}
          <nav
            className="border-border-default bg-bg-raised flex rounded-xl border p-1"
            aria-label="Date range"
          >
            {(Object.keys(RANGES) as RangeKey[]).map((key) => {
              const active = key === rangeKey;

              return (
                <Link
                  key={key}
                  href={`/admin/dashboard?range=${key}`}
                  aria-current={active ? 'true' : undefined}
                  className={
                    active
                      ? 'bg-navy-900 text-on-navy rounded-lg px-3.5 py-1.5 text-sm font-semibold'
                      : 'text-fg-muted hover:text-fg rounded-lg px-3.5 py-1.5 text-sm transition-colors'
                  }
                >
                  {RANGES[key].label}
                </Link>
              );
            })}
          </nav>

          <Link
            href="/admin/products"
            className="bg-accent text-fg-on-accent hover:bg-accent-hover inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add product
          </Link>
        </div>
      </div>

      {/* ---------------------------------------------------------- */}
      {/* revenue, new customers, on sale                             */}
      {/* ---------------------------------------------------------- */}
      <section aria-labelledby="money" className="mb-4">
        <h2 id="money" className="sr-only">
          Money and growth
        </h2>

        <div className="grid gap-4 lg:grid-cols-[1.9fr_1fr] [&>*]:min-w-0">
          <div className="bg-navy-900 text-on-navy rounded-3xl p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-on-navy-muted text-sm">Revenue</p>
                <p className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="font-display text-4xl font-bold tracking-tight sm:text-5xl">
                    {formatCents(revenueCents, currency)}
                  </span>
                  <span className="text-on-navy-subtle text-sm">
                    before refunds
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <span className="bg-on-navy/10 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium">
                  <span
                    className="bg-success size-1.5 rounded-full"
                    aria-hidden="true"
                  />
                  {counts.paidOrders} paid{' '}
                  {counts.paidOrders === 1 ? 'order' : 'orders'}
                </span>
                <span className="bg-on-navy/10 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium">
                  <span
                    className="bg-danger size-1.5 rounded-full"
                    aria-hidden="true"
                  />
                  {counts.failedOrders} failed
                </span>
              </div>
            </div>

            <div className="mt-6">
              <BarSeries
                points={bars}
                label={`Revenue for each day of ${range.words}, in ${currency}`}
                ticks={[
                  dayLabel(series[0]?.day ?? ''),
                  middle ? dayLabel(middle) : '',
                  `Today · ${formatCents(series.at(-1)?.cents ?? 0, currency)}`,
                ]}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            {/* New customers. */}
            <Card className="flex flex-col p-6">
              <div className="flex items-start justify-between gap-3">
                <p className="text-fg text-sm font-medium">New customers</p>
                <Link
                  href="/admin/users"
                  className="border-border-default text-fg-muted hover:border-accent hover:text-accent grid size-8 place-items-center rounded-lg border transition-colors"
                  aria-label="Open the users list"
                >
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>
              </div>

              <p className="font-display text-fg mt-2 text-4xl font-bold tracking-tight">
                {customers.count}
              </p>

              <div className="mt-auto flex items-center gap-3 pt-4">
                {customers.faces.length > 0 ? (
                  <AvatarStack
                    people={customers.faces}
                    total={customers.count}
                    label={`${customers.count} new customers`}
                  />
                ) : null}
                <p className="text-fg-muted text-xs">
                  {customers.count === 0
                    ? 'Nobody signed up in this period'
                    : 'Accounts created this period'}
                </p>
              </div>
            </Card>

            {/* On sale. */}
            <Card className="flex flex-col p-6">
              <div className="flex items-start justify-between gap-3">
                <p className="text-fg text-sm font-medium">On sale</p>
                <p className="text-fg-subtle text-xs">
                  {stats.catalogue.draft} in draft
                </p>
              </div>

              <p className="font-display text-fg mt-2 text-4xl font-bold tracking-tight">
                {stats.catalogue.published}
              </p>

              <div className="mt-auto pt-4">
                <SplitBar
                  done={mix.withFile}
                  total={stats.catalogue.published}
                  label={`${mix.withFile} of ${stats.catalogue.published} published products have a file`}
                />

                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-fg-muted text-xs">
                    {mix.withFile} of {stats.catalogue.published} have a file
                  </p>

                  {stats.attention.publishedWithoutFile > 0 ? (
                    <Link
                      href="/admin/products"
                      className="text-accent text-xs font-semibold"
                    >
                      Fix {stats.attention.publishedWithoutFile} →
                    </Link>
                  ) : null}
                </div>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* attention and catalogue mix                                 */}
      {/* ---------------------------------------------------------- */}
      <section
        id="attention"
        aria-labelledby="attention-heading"
        className="mb-4 scroll-mt-6"
      >
        <div className="grid gap-4 lg:grid-cols-[1.9fr_1fr] [&>*]:min-w-0">
          <Card className="p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2
                id="attention-heading"
                className="text-fg text-base font-semibold"
              >
                Needs your attention
              </h2>
              {attention.length > 0 ? (
                <Badge tone="danger">{attention.length} open</Badge>
              ) : null}
            </div>

            {attention.length === 0 ? (
              <p className="text-fg-muted py-6 text-center text-sm">
                Nothing is stuck. No failed payments, no abandoned checkouts,
                and everything on sale has a file behind it.
              </p>
            ) : (
              <ul className="flex list-none flex-col gap-3 p-0">
                {attention.map((item) => {
                  const warn = item.tone === 'warn';

                  return (
                    <li
                      key={item.key}
                      className={
                        warn
                          ? 'border-danger/20 bg-danger/5 flex flex-wrap items-center gap-4 rounded-2xl border p-4'
                          : 'border-warning/20 bg-warning/5 flex flex-wrap items-center gap-4 rounded-2xl border p-4'
                      }
                    >
                      <div className="min-w-[14rem] flex-1">
                        <p className="text-fg text-sm font-semibold">
                          {item.count} {item.label.toLowerCase()}
                        </p>
                        <p className="text-fg-muted mt-1 text-xs">
                          {item.detail}
                        </p>
                      </div>

                      <Link
                        href={item.href}
                        className={
                          warn
                            ? 'bg-navy-900 text-on-navy shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold'
                            : 'border-border-default bg-bg-raised text-fg hover:border-accent shrink-0 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors'
                        }
                      >
                        {item.action}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card className="flex flex-col p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-fg text-base font-semibold">Catalogue mix</h2>
              <p className="text-fg-subtle text-xs">
                {mix.total} {mix.total === 1 ? 'workbook' : 'workbooks'}
              </p>
            </div>

            {trackSegments.length === 0 ? (
              <p className="text-fg-muted text-sm">
                Nothing is published yet, so there is no mix to show.
              </p>
            ) : (
              <>
                <SegmentedBar
                  segments={trackSegments}
                  label={trackSegments
                    .map((segment) => `${segment.label}: ${segment.value}`)
                    .join(', ')}
                />

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
                  {trackSegments.map((segment, index) => (
                    <div
                      key={segment.key}
                      className="flex items-center justify-between gap-2"
                    >
                      <dt className="text-fg-muted flex min-w-0 items-center gap-2 text-xs">
                        <span
                          className={`${segmentTone(index)} size-2 shrink-0 rounded-full`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{segment.label}</span>
                      </dt>
                      <dd className="text-fg text-xs font-semibold">
                        {segment.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            )}

            <div className="border-border-default mt-auto flex items-center justify-between gap-2 border-t pt-4">
              <p className="text-fg-subtle text-xs">
                {mix.paid} paid
                {mix.free > 0
                  ? ` · ${mix.free} free${mix.freeTitle ? ` (${mix.freeTitle})` : ''}`
                  : ''}
              </p>
              <Link
                href="/admin/products"
                className="text-accent text-xs font-semibold"
              >
                Catalogue →
              </Link>
            </div>
          </Card>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* recent orders and activity                                  */}
      {/* ---------------------------------------------------------- */}
      <section
        aria-labelledby="recent"
        className="grid gap-4 lg:grid-cols-[1.9fr_1fr] [&>*]:min-w-0"
      >
        <Card className="p-0">
          <div className="flex items-center justify-between gap-3 p-6 pb-4">
            <h2 id="recent" className="text-fg text-base font-semibold">
              Recent orders
            </h2>
            <Link
              href="/admin/orders"
              className="text-accent text-sm font-semibold"
            >
              View all →
            </Link>
          </div>

          {recent.length === 0 ? (
            <p className="text-fg-muted px-6 pb-6 text-sm">
              No orders yet. The first one will appear here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] border-collapse text-sm">
                <thead>
                  <tr className="border-border-default text-fg-subtle border-y text-left text-xs">
                    <th scope="col" className="px-6 py-2.5 font-medium">
                      Customer
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Order
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Status
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-right font-medium"
                    >
                      Total
                    </th>
                    <th
                      scope="col"
                      className="px-6 py-2.5 text-right font-medium"
                    >
                      When
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((order) => (
                    <tr
                      key={order.id}
                      className="border-border-default border-b last:border-0"
                    >
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar
                            name={order.customerName}
                            email={order.email}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-fg truncate font-medium">
                              {displayNameOf(order.customerName, order.email)}
                            </p>
                            <p className="text-fg-subtle truncate text-xs">
                              {order.productTitle ??
                                `${order.itemCount} products`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="text-fg-muted px-3 py-3 font-mono text-xs whitespace-nowrap">
                        ISK-{order.number}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={statusTone(order.status)}>
                          {statusWords(order.status, order.totalCents)}
                        </Badge>
                      </td>
                      <td className="text-fg px-3 py-3 text-right font-semibold whitespace-nowrap">
                        {formatCents(order.totalCents, order.currency)}
                      </td>
                      <td className="text-fg-subtle px-6 py-3 text-right text-xs whitespace-nowrap">
                        {ago(order.createdAt, now)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-fg text-base font-semibold">Activity</h2>
            <Link
              href="/admin/audit"
              className="text-accent text-sm font-semibold"
            >
              Audit log →
            </Link>
          </div>

          {activity.length === 0 ? (
            <p className="text-fg-muted text-sm">
              Nothing has been recorded yet.
            </p>
          ) : (
            <ul className="flex list-none flex-col gap-4 p-0">
              {activity.map((entry) => (
                <li key={entry.id} className="flex gap-3">
                  <span
                    className="bg-bg-sunken text-fg-muted mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg"
                    aria-hidden="true"
                  >
                    <ArrowRight className="size-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-fg text-sm leading-snug">
                      {entry.summary}
                    </p>
                    <p className="text-fg-subtle mt-0.5 text-xs">
                      {clock.format(entry.createdAt)} ·{' '}
                      {displayNameOf(entry.actorName, entry.actorEmail)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </>
  );
}
