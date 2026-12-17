/**
 * (admin)/admin/page.tsx
 * The staff dashboard: how the shop is doing, what needs a human, and
 * where to go next.
 *
 * This replaced a page that was two links and no data. The shape follows
 * what ecommerce admin panels have converged on - a row of headline
 * figures, then what needs attention, then ranked tables - but with one
 * deliberate inversion: "needs attention" sits ABOVE the best sellers.
 *
 * The reason is that a dashboard's job is not to be read, it is to be
 * glanced at. Revenue is interesting; a product that is on sale with no
 * file behind it is someone being charged for something they cannot have.
 * The urgent thing goes where the eye lands first, and the pleasant thing
 * goes below it.
 *
 * Every figure here is gross and rolling-30-days. See server/stats.ts for
 * why both of those are deliberate.
 */
import {
  AlertTriangle,
  ArrowRight,
  Package,
  Plus,
  ScrollText,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Donut, Sparkline, TrendArea } from '@/components/ui/chart';
import { Stat } from '@/components/ui/stat';
import { attentionItems, compare } from '@/features/admin/dashboard-math';
import { adminStats } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import { formatCents } from '@/lib/money';

export const dynamic = 'force-dynamic';

const WINDOW_LABEL = 'the 30 days before';
const WINDOW_DAYS = 30;

/** "2026-06-15" to "15 Jun", for an axis that has to stay narrow. */
function shortDate(iso: string): string {
  const parsed = new Date(`${iso}T00:00:00.000Z`);

  return Number.isNaN(parsed.getTime())
    ? iso
    : new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }).format(parsed);
}

export default async function AdminOverviewPage() {
  /* Checked here, not only in the layout. See features/admin/server/guard. */
  const staff = await requireStaff();

  /*
   * Fired together. The figures and the shapes are independent queries,
   * so awaiting them in turn would add the two latencies up for nothing.
   */
  const [stats, series] = await Promise.all([
    adminStats().read(),
    adminStats().series(undefined, WINDOW_DAYS),
  ]);

  const needsAttention = attentionItems(stats.attention);

  const dailyRevenue = series.map((point) => point.cents);
  const dailyOrders = series.map((point) => point.orders);

  /*
   * Four labels across thirty days: the first, last, and two in between.
   * Every date would be unreadable, and a chart whose axis cannot be
   * read is decoration.
   */
  const ticks = [0, 10, 20, series.length - 1]
    .map((index) => series[index]?.day)
    .filter((day): day is string => Boolean(day))
    .map((day) => shortDate(day));

  /* Whether anything at all happened in the window. */
  const hasSales = dailyRevenue.some((cents) => cents > 0);

  return (
    <>
      <div className="bg-gradient-brand mb-8 flex flex-col justify-between gap-5 rounded-2xl p-6 sm:flex-row sm:items-end sm:p-8">
        <div>
          <p className="text-on-navy-muted text-xs font-semibold tracking-[0.18em] uppercase">
            Store overview
          </p>
          <h1 className="text-on-navy mt-2 text-3xl font-bold tracking-tight">
            Last 30 days
          </h1>
          <p className="text-on-navy-muted mt-2 text-sm">
            Signed in as {staff.email}, with the {staff.role} role.
          </p>
        </div>
        <Link
          href="/admin/products/new"
          className="bg-accent text-fg-on-accent inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
        >
          <Plus className="size-4" /> Add product
        </Link>
      </div>

      {/* The headline four. */}
      <section aria-labelledby="figures" className="mb-8">
        <h2 id="figures" className="sr-only">
          Headline figures
        </h2>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Revenue"
            value={formatCents(stats.revenue.current, stats.currency)}
            hint="Before refunds"
            trend={{
              ...compare(stats.revenue.current, stats.revenue.previous),
              label: WINDOW_LABEL,
            }}
            chart={
              <Sparkline
                values={dailyRevenue}
                label={`Daily takings over the last ${WINDOW_DAYS} days`}
              />
            }
          />
          <Stat
            label="Paid orders"
            value={String(stats.paidOrders.current)}
            trend={{
              ...compare(stats.paidOrders.current, stats.paidOrders.previous),
              label: WINDOW_LABEL,
            }}
            chart={
              <Sparkline
                values={dailyOrders}
                tone="success"
                label={`Orders a day over the last ${WINDOW_DAYS} days`}
              />
            }
          />
          <Stat
            label="New customers"
            value={String(stats.newCustomers.current)}
            trend={{
              ...compare(
                stats.newCustomers.current,
                stats.newCustomers.previous,
              ),
              label: WINDOW_LABEL,
            }}
          />
          <Stat
            label="On sale"
            value={String(stats.catalogue.published)}
            hint={
              stats.catalogue.draft > 0
                ? `${stats.catalogue.draft} still in draft`
                : 'Nothing waiting in draft'
            }
          />
        </div>
      </section>

      {/* Needs attention - deliberately above the pleasant numbers. */}
      <section aria-labelledby="attention" className="mb-8">
        <h2
          id="attention"
          className="text-fg mb-3 flex items-center gap-2 text-sm font-semibold"
        >
          <AlertTriangle className="text-accent size-4" aria-hidden="true" />
          Needs a human
        </h2>

        {needsAttention.length === 0 ? (
          <Card className="p-5">
            <p className="text-fg-muted text-sm">
              Nothing is stuck. No failed payments, no abandoned checkouts, and
              everything on sale has a file behind it.
            </p>
          </Card>
        ) : (
          <ul className="flex list-none flex-col gap-2 p-0">
            {needsAttention.map((item) => (
              <li key={item.key}>
                <Link href={item.href} className="group block">
                  <Card className="hover:border-accent flex items-center gap-4 p-4 transition-colors">
                    <Badge tone={item.tone === 'warn' ? 'warning' : 'neutral'}>
                      {item.count}
                    </Badge>
                    <p className="text-fg flex-1 text-sm">{item.label}</p>
                    <ArrowRight
                      className="text-fg-subtle group-hover:text-accent size-4"
                      aria-hidden="true"
                    />
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/*
        The shape of the month, and what the catalogue looks like.

        Deliberately BELOW "needs a human" and above "selling best". The
        page's rule is that the urgent thing goes where the eye lands
        first; a revenue chart is the pleasant kind of information, however
        large it is drawn.
      */}
      <section aria-labelledby="shape" className="mb-8">
        <h2 id="shape" className="sr-only">
          How the month looked
        </h2>

        <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
          <Card className="p-5">
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <div>
                <h3 className="text-fg text-sm font-semibold">Takings</h3>
                <p className="text-fg-subtle text-xs">
                  Day by day, last {WINDOW_DAYS} days
                </p>
              </div>
              <p className="text-fg text-xl font-bold tracking-tight">
                {formatCents(stats.revenue.current, stats.currency)}
              </p>
            </div>

            {hasSales ? (
              <TrendArea
                values={dailyRevenue}
                ticks={ticks}
                label={`Takings for each of the last ${WINDOW_DAYS} days, in ${stats.currency}`}
              />
            ) : (
              /*
               * An empty state rather than a flat line along the middle.
               * A chart of thirty zeroes looks like a broken chart, and
               * somebody would spend an afternoon debugging it.
               */
              <p className="text-fg-muted py-12 text-center text-sm">
                Nothing has sold in the last {WINDOW_DAYS} days, so there is no
                shape to draw yet.
              </p>
            )}
          </Card>

          <Card className="flex flex-col p-5">
            <h3 className="text-fg text-sm font-semibold">Catalogue</h3>
            <p className="text-fg-subtle mb-2 text-xs">
              What is on sale, and what is not
            </p>

            <div className="mx-auto w-40 py-2">
              <Donut
                label={`${stats.catalogue.published} published and ${stats.catalogue.draft} draft products`}
                centreValue={String(
                  stats.catalogue.published + stats.catalogue.draft,
                )}
                centreLabel="products"
                slices={[
                  {
                    label: 'Published',
                    value: stats.catalogue.published,
                    tone: 'accent',
                  },
                  {
                    label: 'Draft',
                    value: stats.catalogue.draft,
                    tone: 'muted',
                  },
                ]}
              />
            </div>

            <dl className="mt-auto flex list-none flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-fg-muted flex items-center gap-2">
                  <span className="bg-accent size-2 rounded-full" />
                  On sale
                </dt>
                <dd className="text-fg font-semibold">
                  {stats.catalogue.published}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-fg-muted flex items-center gap-2">
                  <span className="bg-border-strong size-2 rounded-full" />
                  Draft
                </dt>
                <dd className="text-fg font-semibold">
                  {stats.catalogue.draft}
                </dd>
              </div>
              {stats.attention.publishedWithoutFile > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-warning flex items-center gap-2">
                    <span className="bg-warning size-2 rounded-full" />
                    On sale with no file
                  </dt>
                  <dd className="text-warning font-semibold">
                    {stats.attention.publishedWithoutFile}
                  </dd>
                </div>
              ) : null}
            </dl>
          </Card>
        </div>
      </section>

      {/* Best sellers. */}
      <section aria-labelledby="top" className="mb-8">
        <h2
          id="top"
          className="text-fg mb-3 flex items-center gap-2 text-sm font-semibold"
        >
          <TrendingUp className="text-accent size-4" aria-hidden="true" />
          Selling best
        </h2>

        {stats.topProducts.length === 0 ? (
          <Card className="p-5">
            <p className="text-fg-muted text-sm">
              Nothing has sold in the last 30 days.
            </p>
          </Card>
        ) : (
          <Card className="divide-border-default divide-y p-0">
            {stats.topProducts.map((p) => (
              <div
                key={p.slug}
                className="flex items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0">
                  <p className="text-fg truncate text-sm font-medium">
                    {p.title}
                  </p>
                  <p className="text-fg-muted mt-0.5 text-xs">
                    {p.units} {p.units === 1 ? 'copy' : 'copies'}
                  </p>
                </div>
                <p className="text-fg shrink-0 text-sm font-medium">
                  {formatCents(p.revenueCents, stats.currency)}
                </p>
              </div>
            ))}
          </Card>
        )}
      </section>

      {/* Who holds the keys. */}
      <section aria-labelledby="staff" className="mb-8">
        <h2
          id="staff"
          className="text-fg mb-3 flex items-center gap-2 text-sm font-semibold"
        >
          <ShieldCheck className="text-accent size-4" aria-hidden="true" />
          Who can get in here
        </h2>

        <Card className="divide-border-default divide-y p-0">
          {stats.staff.map((member) => (
            <div
              key={member.email}
              className="flex items-center justify-between gap-4 p-4"
            >
              <div className="min-w-0">
                <p className="text-fg truncate text-sm">
                  {member.name ?? member.email}
                </p>
                {member.name ? (
                  <p className="text-fg-muted mt-0.5 truncate text-xs">
                    {member.email}
                  </p>
                ) : null}
              </div>
              <Badge tone={member.role === 'owner' ? 'warning' : 'neutral'}>
                {member.role}
              </Badge>
            </div>
          ))}
        </Card>

        {/*
          The rules are stated here rather than discovered on refusal. A
          person about to hand out access should know the shape of what
          they can do before they try it.
        */}
        <p className="text-fg-muted mt-2 text-xs">
          Change a role from{' '}
          <Link href="/admin/members" className="text-accent underline">
            Members
          </Link>
          . Only an owner can make another owner, nobody can change their own
          role, and the last owner cannot be demoted — that one has no way back
          without a terminal.
        </p>
      </section>

      {/* Where to go. */}
      <section aria-labelledby="tools">
        <h2
          id="tools"
          className="text-fg mb-3 flex items-center gap-2 text-sm font-semibold"
        >
          <Package className="text-accent size-4" aria-hidden="true" />
          Tools
        </h2>

        <ul className="grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
          <ToolLink
            href="/admin/members"
            icon={<Users className="size-4" aria-hidden="true" />}
            title="Members"
            blurb="Look someone up, see what they own, grant or revoke it."
          />
          <ToolLink
            href="/admin/audit"
            icon={<ScrollText className="size-4" aria-hidden="true" />}
            title="Audit log"
            blurb="Everything staff have done, oldest entries kept for good."
          />
        </ul>

        <Card className="mt-3 p-5">
          <p className="text-fg text-sm font-semibold">Not here yet</p>
          <p className="text-fg-muted mt-1 text-xs">
            Writing product copy, setting prices and uploading a new workbook
            file are still done from a terminal. Publishing a file is{' '}
            <code>pnpm workbook:publish</code>
            {'; '}the rest is SQL. Each one lands here as it is built, and each
            writes to the audit log.
          </p>
        </Card>
      </section>
    </>
  );
}

function ToolLink({
  href,
  icon,
  title,
  blurb,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  blurb: string;
}) {
  return (
    <li>
      <Link href={href} className="block">
        <Card className="hover:border-accent flex items-start gap-3 p-5 transition-colors">
          <span className="bg-accent-subtle text-accent grid size-9 shrink-0 place-items-center rounded-md">
            {icon}
          </span>
          <div>
            <p className="text-fg text-sm font-semibold">{title}</p>
            <p className="text-fg-muted mt-1 text-xs">{blurb}</p>
          </div>
        </Card>
      </Link>
    </li>
  );
}
