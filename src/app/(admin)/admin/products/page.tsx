/**
 * (admin)/admin/products/page.tsx
 * The catalogue: what is for sale, what it costs, and - the question
 * this page exists to answer - whether a buyer would actually receive
 * anything.
 *
 * Every filter lives in the URL rather than in component state, so a
 * filtered view is something one member of staff can send to another,
 * and so the back button means what it looks like it means.
 */

import { Package, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  type CatalogueRow,
  CatalogueTable,
} from '@/features/admin/components/catalogue-table';
import {
  EmptyState,
  FilterTabs,
  PageHead,
  Pager,
  PageStat,
  StatRow,
} from '@/features/admin/components/page-chrome';
import { WorkbookEditor } from '@/features/admin/components/workbook-editor';
import { adminProducts } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import type { ProductListRow } from '@/features/admin/server/products';
import { LEVEL_LABELS } from '@/features/catalog/labels';
import { format, money } from '@/lib/money';

export const metadata: Metadata = { title: 'Products' };
export const dynamic = 'force-dynamic';

const PER_PAGE = 8;

type View = 'all' | 'missing' | 'ready' | 'draft';

const VIEWS: Record<View, string> = {
  all: 'All',
  missing: 'Missing file',
  ready: 'Ready',
  draft: 'Draft',
};

function isView(value: unknown): value is View {
  return typeof value === 'string' && value in VIEWS;
}

function priceLabel(row: {
  isFree: boolean;
  amountCents: number | null;
  currency: string | null;
}): string {
  if (row.isFree) return 'Free';
  if (row.amountCents === null) return 'No price';

  return (row.currency ?? 'USD').toUpperCase() === 'USD'
    ? format(money(row.amountCents))
    : `${(row.amountCents / 100).toFixed(2)} ${(row.currency ?? '').toUpperCase()}`;
}

/** Whether a row belongs in the chosen view. */
function matchesView(row: ProductListRow, view: View): boolean {
  if (view === 'draft') return row.status === 'draft';
  if (view === 'ready')
    return row.status === 'published' && row.hasCurrentVersion;
  if (view === 'missing')
    return row.status === 'published' && !row.hasCurrentVersion;
  return true;
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();

  const params = await searchParams;
  const view: View = isView(params.view) ? params.view : 'all';
  const track = typeof params.track === 'string' ? params.track : '';
  const level = typeof params.level === 'string' ? params.level : '';
  const editing = typeof params.edit === 'string' ? params.edit : null;
  const page = Math.max(1, Number(params.page) || 1);

  const [all, summary] = await Promise.all([
    adminProducts().list(),
    adminProducts().summary(),
  ]);

  /*
   * Counts for the pills come from the whole catalogue, before the
   * track and level filters narrow it. A pill reading "Missing file 16"
   * that drops to 2 the moment you pick a track is telling you about
   * the filter, not about the shop.
   */
  const counts: Record<View, number> = {
    all: all.length,
    missing: all.filter((row) => matchesView(row, 'missing')).length,
    ready: all.filter((row) => matchesView(row, 'ready')).length,
    draft: all.filter((row) => matchesView(row, 'draft')).length,
  };

  const filtered = all.filter(
    (row) =>
      matchesView(row, view) &&
      (track === '' || row.trackName === track) &&
      (level === '' || row.level === level),
  );

  const start = (page - 1) * PER_PAGE;
  const rows = filtered.slice(start, start + PER_PAGE);

  /**
   * Keep every other filter when one of them changes.
   *
   * Written as "current state, then the change on top" so that no link
   * has to remember what the others are holding. `null` clears a
   * parameter, and defaults are left out entirely - a URL carrying
   * view=all&page=1 is noise in somebody's address bar.
   */
  function href(changes: Record<string, string | number | null>): string {
    const merged: Record<string, string | number | null> = {
      view: view === 'all' ? null : view,
      track: track || null,
      level: level || null,
      edit: editing,
      page: page > 1 ? page : null,
      ...changes,
    };

    const next = new URLSearchParams();

    for (const [key, value] of Object.entries(merged)) {
      if (value === null || value === '' || value === undefined) continue;
      if (key === 'view' && value === 'all') continue;
      if (key === 'page' && Number(value) <= 1) continue;
      next.set(key, String(value));
    }

    const query = next.toString();
    return query ? `/admin/products?${query}` : '/admin/products';
  }

  const open = editing
    ? (all.find((row) => row.slug === editing) ?? null)
    : null;

  const range =
    summary.minCents === null || summary.maxCents === null
      ? '—'
      : summary.minCents === summary.maxCents
        ? format(money(summary.minCents))
        : `${format(money(summary.minCents))}–${format(money(summary.maxCents))}`;

  return (
    <>
      <PageHead
        eyebrow="Catalogue"
        title="Products"
        blurb={`${summary.total} workbook${summary.total === 1 ? '' : 's'} across ${summary.tracks.length} tracks. Prices live here, never in code.`}
        actions={
          <>
            {/*
              Bundles exist as a product type; coupons do not exist at
              all yet. Labelled the way the design labels it, and marked
              Soon rather than wired to a half-truth - the same
              treatment the rail already gives Analytics and Settings.
            */}
            <span className="border-border-default text-fg-subtle inline-flex cursor-default items-center gap-2 rounded-xl border px-4 py-2.5 text-sm">
              Bundles &amp; coupons
              <span className="bg-bg-sunken rounded-full px-2 py-0.5 text-[10px] font-semibold">
                Soon
              </span>
            </span>
            <Link
              href="/admin/products/new"
              className="bg-accent text-fg-on-accent inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition-transform hover:-translate-y-0.5"
            >
              <Plus className="size-4" /> Add product
            </Link>
          </>
        }
      />

      <StatRow>
        <PageStat label="On sale" value={summary.onSale} />
        <PageStat
          label="Ready to deliver"
          value={summary.readyToDeliver}
          tone="success"
        />
        <PageStat
          label="Missing a file"
          value={summary.missingFile}
          tone={summary.missingFile > 0 ? 'danger' : 'plain'}
        />
        <PageStat label="Price range" value={range} />
      </StatRow>

      <div className="grid items-start gap-5 xl:grid-cols-[1.9fr_1fr]">
        <section className="border-border-default bg-bg-raised overflow-hidden rounded-2xl border shadow-sm">
          <div className="flex flex-col gap-3 p-4">
            <FilterTabs
              label="Filter workbooks"
              active={view}
              tabs={(Object.keys(VIEWS) as View[]).map((key) => ({
                key,
                label: VIEWS[key],
                count: counts[key],
                href: href({ view: key, page: 1 }),
              }))}
            />

            {/*
              Plain links in a <details>, not a <select> with an onChange
              handler. A select that navigates needs JavaScript to do
              anything at all, and these are the filters somebody reaches
              for first on a slow connection.
            */}
            <div className="flex flex-wrap gap-2">
              <FilterMenu
                label={track === '' ? 'All tracks' : track}
                active={track !== ''}
                options={[
                  { label: 'All tracks', href: href({ track: null, page: 1 }) },
                  ...summary.tracks.map((entry) => ({
                    label: entry.name,
                    href: href({ track: entry.name, page: 1 }),
                  })),
                ]}
              />
              <FilterMenu
                label={
                  level === '' ? 'Any level' : (LEVEL_LABELS[level] ?? level)
                }
                active={level !== ''}
                options={[
                  { label: 'Any level', href: href({ level: null, page: 1 }) },
                  ...Object.entries(LEVEL_LABELS).map(([key, name]) => ({
                    label: name,
                    href: href({ level: key, page: 1 }),
                  })),
                ]}
              />
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="p-4 pt-0">
              <EmptyState
                icon={<Package className="size-5" />}
                title={
                  all.length === 0
                    ? 'Start your catalogue'
                    : 'Nothing matches those filters'
                }
                blurb={
                  all.length === 0
                    ? 'Create your first workbook and attach the file buyers download.'
                    : 'Try a different view, track or level.'
                }
              />
            </div>
          ) : (
            <>
              <CatalogueTable
                editingSlug={editing}
                rows={rows.map(
                  (row): CatalogueRow => ({
                    id: row.id,
                    slug: row.slug,
                    title: row.title,
                    type: row.type,
                    status: row.status,
                    level: row.level,
                    trackName: row.trackName,
                    priceLabel: priceLabel(row),
                    membersIncluded: row.membersIncluded,
                    hasCurrentVersion: row.hasCurrentVersion,
                    href: href({ edit: row.slug }),
                  }),
                )}
              />
              <Pager
                noun="workbooks"
                shown={rows.length}
                total={filtered.length}
                previousHref={page > 1 ? href({ page: page - 1 }) : null}
                nextHref={
                  start + PER_PAGE < filtered.length
                    ? href({ page: page + 1 })
                    : null
                }
              />
            </>
          )}
        </section>

        {open ? (
          <WorkbookEditor
            workbook={{
              slug: open.slug,
              title: open.title,
              type: open.type,
              status: open.status,
              priceLabel: priceLabel(open),
              amountCents: open.isFree ? null : open.amountCents,
              downloadLimit: open.downloadLimit,
              membersIncluded: open.membersIncluded,
              hasCurrentVersion: open.hasCurrentVersion,
            }}
          />
        ) : (
          <aside className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <h2 className="text-fg font-semibold">Edit workbook</h2>
            <p className="text-fg-muted mt-2 text-sm">
              Pick a workbook on the left to change its price, download limit,
              or whether members read it included.
            </p>
          </aside>
        )}
      </div>
    </>
  );
}

/**
 * A dropdown built from links.
 *
 * <details> gives the open and close behaviour for free, keyboard
 * included, with no JavaScript - which matters because this is a
 * server component and making it a client one to hold "is the menu
 * open" would ship a bundle to render four links.
 */
function FilterMenu({
  label,
  options,
  active,
}: {
  label: string;
  options: { label: string; href: string }[];
  active: boolean;
}) {
  return (
    <details className="relative">
      <summary
        className={`border-border-default bg-bg-raised text-fg hover:border-accent cursor-pointer list-none rounded-xl border px-3 py-2 text-sm ${
          active ? 'border-accent text-accent font-medium' : ''
        }`}
      >
        {label}
      </summary>
      <div className="border-border-default bg-bg-raised absolute z-10 mt-1 min-w-48 rounded-xl border p-1 shadow-lg">
        {options.map((option) => (
          <Link
            key={option.href}
            href={option.href}
            className="text-fg hover:bg-bg-sunken block rounded-lg px-3 py-2 text-sm"
          >
            {option.label}
          </Link>
        ))}
      </div>
    </details>
  );
}
