/**
 * product-aside.tsx
 * The right-hand rail on a single workbook: how it looks in the shop,
 * how it has sold, and what staff have done to it.
 *
 * Server-rendered. Nothing here is interactive, so making it a client
 * component would ship the audit log formatting to the browser for no
 * gain.
 */
import Link from 'next/link';
import { ProductCover } from '@/features/catalog/components/product-cover';
import { format, money } from '@/lib/money';
import type { ProductChange, ProductStats } from '../server/product-insight';

const when = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

/** One figure in the "Last 30 days" grid. */
function Figure({
  label,
  value,
  alarm = false,
}: {
  label: string;
  value: string;
  alarm?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 ${
        alarm
          ? 'border-warning/40 bg-warning/5'
          : 'border-border-default bg-bg-sunken'
      }`}
    >
      <p className="text-fg-muted text-xs">{label}</p>
      <p
        className={`mt-0.5 text-xl font-semibold ${
          alarm ? 'text-warning' : 'text-fg'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export function ProductAside({
  slug,
  title,
  type,
  colourToken,
  amountCents,
  currency,
  membersIncluded,
  stats,
  changes,
}: {
  slug: string;
  title: string;
  type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
  /* The track's colour token: the cover's hue, and the word at its foot. */
  colourToken?: string | undefined;
  amountCents: number | null;
  currency: string | null;
  membersIncluded: boolean;
  stats: ProductStats;
  changes: ProductChange[];
}) {
  const price =
    amountCents === null
      ? null
      : format(money(amountCents, (currency ?? 'USD') as 'USD'));

  return (
    <div className="flex flex-col gap-4">
      {/* How the shop sees it. */}
      <section className="bg-navy-900 rounded-2xl p-5 shadow-sm">
        <p className="text-on-navy-subtle text-xs font-semibold tracking-wider uppercase">
          On the store
        </p>
        {/*
          A portrait box, because the cover is drawn 3:4 and painted
          with preserveAspectRatio="slice" - it crops to fill rather
          than letter-boxing. In a wide short box that crops to the
          middle of the artwork and the title blows up to fill it, so
          the shape has to match what the store actually shows.
        */}
        <div className="mx-auto mt-3 w-36 overflow-hidden rounded-xl shadow-lg">
          <ProductCover
            slug={slug}
            title={title}
            type={type}
            colourToken={colourToken}
            className="aspect-[3/4] w-full"
          />
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-on-navy text-lg font-semibold">
            {price ?? 'No price yet'}
          </p>
          {membersIncluded && (
            <span className="bg-cobalt-400/20 text-cobalt-200 rounded-full px-2.5 py-1 text-xs font-medium">
              In membership
            </span>
          )}
        </div>
      </section>

      {/* What it has done lately. */}
      <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
        <h2 className="text-fg text-base font-semibold">Last 30 days</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <Figure label="Sold" value={String(stats.sold)} />
          <Figure
            label="Revenue"
            value={format(
              money(stats.revenueCents, (currency ?? 'USD') as 'USD'),
            )}
          />
          <Figure
            label="Failed checkouts"
            value={String(stats.failedCheckouts)}
            /*
             * Amber only when there are some. A nil failure count is
             * good news and should not be coloured like a problem.
             */
            alarm={stats.failedCheckouts > 0}
          />
          <Figure label="Reviews" value={String(stats.reviews)} />
        </div>
        <Link
          href={`/admin/orders?q=${encodeURIComponent(title)}`}
          className="text-accent mt-3 inline-block text-sm hover:underline"
        >
          See its orders →
        </Link>
      </section>

      {/* Who touched it. */}
      <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-fg text-base font-semibold">Recent changes</h2>
          <Link
            href="/admin/audit"
            className="text-accent text-sm hover:underline"
          >
            Audit log →
          </Link>
        </div>

        {changes.length === 0 ? (
          <p className="text-fg-muted mt-3 text-sm">
            Nothing recorded against this workbook yet.
          </p>
        ) : (
          <ul className="mt-3 flex list-none flex-col gap-3 p-0">
            {changes.map((change) => (
              <li key={change.id} className="flex items-start gap-2.5">
                <span className="bg-cobalt-500/15 text-cobalt-300 mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold">
                  {(change.actorEmail ?? '?').slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-fg text-sm">{change.summary}</p>
                  <p className="text-fg-subtle text-xs">
                    {when.format(change.createdAt)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
