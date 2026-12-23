/**
 * (admin)/admin/products/[slug]/page.tsx
 * One workbook, in full: what it says in the shop, what it costs, what
 * buyers download, how it has sold, and who changed it.
 *
 * The tabs are in the address rather than in React state. A member of
 * staff who finds a problem under "Files & versions" can send that
 * exact view to somebody else, and the back button does what it looks
 * like it does.
 */
import { AlertTriangle, Copy, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDb } from '@/db';
import { CatalogueActions } from '@/features/admin/catalogue-actions';
import type { TrackOption } from '@/features/admin/components/new-workbook-form';
import { ProductAside } from '@/features/admin/components/product-aside';
import { ProductBonusesTab } from '@/features/admin/components/product-bonuses-tab';
import {
  ProductDetailsTab,
  SAVE_BAR_SLOT_ID,
} from '@/features/admin/components/product-details-tab';
import { ProductFileSlots } from '@/features/admin/components/product-file-slots';
import { ProductStoryEditor } from '@/features/admin/components/product-story-editor';
import { StatusButton } from '@/features/admin/components/status-button';
import { canEditCatalog } from '@/features/admin/roles';
import { adminProducts } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import {
  readProductChanges,
  readProductStats,
} from '@/features/admin/server/product-insight';
import { ThumbnailUpload } from '@/features/admin/thumbnail-upload';
import { VersionUpload } from '@/features/admin/version-upload';
import { createBonusesRepository } from '@/features/bonuses/server/bonuses.repository';
import { ProductCover } from '@/features/catalog/components/product-cover';
import { LEVEL_LABELS } from '@/features/catalog/labels';
import { catalog } from '@/features/catalog/server';
import { versionFilesRepository } from '@/features/versions/server';
import { format, money } from '@/lib/money';

export const metadata: Metadata = { title: 'Product' };
export const dynamic = 'force-dynamic';

const TABS = {
  details: 'Details',
  files: 'Files & versions',
  story: 'Product story',
  bonuses: 'Free bonuses',
  sales: 'Sales',
  reviews: 'Reviews',
  history: 'History',
} as const;

type Tab = keyof typeof TABS;

function isTab(value: string | undefined): value is Tab {
  return value !== undefined && value in TABS;
}

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

function size(bytes: number | null): string {
  if (bytes === null) return 'size unknown';
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function Badge({
  tone,
  children,
}: {
  tone: 'good' | 'bad' | 'muted';
  children: React.ReactNode;
}) {
  const tones = {
    good: 'bg-success/10 text-success',
    bad: 'bg-danger/10 text-danger',
    muted: 'bg-bg-sunken text-fg-muted',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const staff = await requireStaff();
  const { slug } = await params;
  const { tab: tabParam } = await searchParams;

  const product = await adminProducts().detail(slug);

  if (!product) notFound();

  const tab: Tab = isTab(tabParam) ? tabParam : 'details';
  const mayEdit = canEditCatalog(staff.role);
  const db = getDb();

  const [
    stats,
    changes,
    storySources,
    releaseFiles,
    tracks,
    bonusCount,
    bonusData,
  ] = await Promise.all([
    readProductStats(db, product.id),
    readProductChanges(db, product.id),
    /* Only the story tab offers to copy another workbook's story, so
       only the story tab pays for the query. It sits in this Promise.all
       rather than after it so that, on the tab that does want it, it
       still runs beside the other two instead of behind them. */
    tab === 'story' && mayEdit
      ? adminProducts().storySources(product.id)
      : Promise.resolve([]),
    /*
     * The current release's files, for the slots. Only on the tab that
     * draws them: every other tab would pay for a query it never shows.
     */
    tab === 'files'
      ? (async () => {
          const current = product.versions.find((v) => v.isCurrent);
          return current
            ? versionFilesRepository().listForVersion(current.id)
            : [];
        })()
      : Promise.resolve([]),
    /* The track picker's options. Six rows, read on the server so the
       select is right on first paint rather than filling in after. */
    tab === 'details' && mayEdit ? catalog().getTracks() : Promise.resolve([]),
    /*
     * The bonuses, their switches, the library and what could be
     * given away - four reads, but only on the tab that draws them.
     * The count for the tab badge is the length of the first, so the
     * badge costs nothing extra on this tab and nothing at all on
     * the others.
     */
    /* One cheap count, so the tab badge is right on every tab. */
    createBonusesRepository(db).countForProduct(product.id),
    tab === 'bonuses'
      ? (async () => {
          const repo = createBonusesRepository(db);
          const [rows, settings, library, giveable] = await Promise.all([
            repo.listForProduct(product.id),
            repo.settingsFor(product.id),
            repo.library(),
            repo.giveableProducts(product.id),
          ]);
          return { rows, settings, library, giveable };
        })()
      : Promise.resolve(null),
  ]);

  const trackOptions: TrackOption[] = tracks.map((track) => ({
    id: track.id,
    slug: track.slug,
    name: track.name,
    colourToken: track.colourToken,
  }));

  const onSale = product.status === 'published';
  const sellingNothing = onSale && !product.hasCurrentVersion;
  const currency = (product.currency ?? 'USD') as 'USD';

  return (
    <>
      <nav
        className="text-fg-muted mb-5 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm"
        aria-label="Breadcrumb"
      >
        <Link href="/admin" className="hover:text-fg">
          Admin
        </Link>
        <span className="px-1.5">/</span>
        <Link href="/admin/products" className="hover:text-fg">
          Products
        </Link>
        <span className="px-1.5">/</span>
        <span className="text-fg max-w-full min-w-0 truncate font-medium">
          {product.title}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Link
            href={`/workbooks/${product.slug}`}
            className="border-border-default bg-bg-raised text-fg hover:border-accent rounded-xl border px-3 py-2 text-xs font-semibold sm:text-sm"
          >
            View on store <ExternalLink className="ml-1 inline size-3.5" />
          </Link>
        </span>
      </nav>

      {/* Who it is, at a glance. */}
      <header className="mb-6 flex flex-wrap items-center gap-4 sm:gap-5">
        <div className="w-16 shrink-0 overflow-hidden rounded-lg">
          <ProductCover
            slug={product.slug}
            title={product.title}
            type={product.type}
            colourToken={product.trackColourToken ?? undefined}
            className="h-20 w-16"
          />
        </div>

        <div className="min-w-0 flex-1">
          <h1 className="text-fg text-2xl font-bold tracking-tight sm:text-3xl">
            {product.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {onSale ? (
              <Badge tone="good">● On sale</Badge>
            ) : (
              <Badge tone="muted">
                {product.status === 'draft' ? 'Draft' : 'Archived'}
              </Badge>
            )}
            {!product.hasCurrentVersion && <Badge tone="bad">● No file</Badge>}
            <span className="text-fg-muted text-sm">
              {product.trackName ?? 'No track'} ·{' '}
              {LEVEL_LABELS[product.level] ?? product.level}
              {product.amountCents !== null &&
                ` · ${format(money(product.amountCents, currency))}`}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex flex-wrap gap-2">
            {/*
            Duplicate takes you to the new-workbook form with this one's
            values. It is a link rather than a button because nothing is
            created until that form is saved - a button here would make
            a half-finished product every time somebody clicked it to
            see what it did.
          */}
            <Link
              href={`/admin/products/new?from=${encodeURIComponent(product.slug)}`}
              className="border-border-default bg-bg-raised text-fg hover:border-accent inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm"
            >
              <Copy className="size-3.5" /> Duplicate
            </Link>
          </div>
          {/*
            Where the Details tab's unsaved-changes bar lands. The form
            that fills it is further down the page, below the tabs, so
            it portals its bar up here where the design puts it - and
            where somebody who has scrolled still sees it.
          */}
          <div id={SAVE_BAR_SLOT_ID} />
        </div>
      </header>

      {/*
        The one state worth interrupting for: it is on sale and there is
        nothing to deliver. Anybody who buys it pays and receives
        nothing, so this sits above the tabs where it cannot be missed
        by opening a different one.
      */}
      {sellingNothing && (
        <section className="border-danger/30 bg-danger/5 mb-5 flex flex-wrap items-center gap-4 rounded-2xl border p-4">
          <AlertTriangle className="text-danger size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-danger text-sm font-semibold">
              On sale, but there&rsquo;s nothing to download
            </p>
            <p className="text-fg-muted mt-0.5 text-sm">
              Anyone who buys it now pays and gets no file. Upload the PDF, or
              unpublish until it&rsquo;s ready.
            </p>
          </div>
          {mayEdit && (
            <div className="flex shrink-0 flex-wrap gap-2">
              <Link
                href={`/admin/products/${product.slug}?tab=details`}
                className="bg-navy-900 text-on-navy rounded-xl px-3 py-2 text-sm font-medium"
              >
                Upload PDF
              </Link>
              <StatusButton
                slug={product.slug}
                status="draft"
                label="Unpublish for now"
                busyLabel="Taking it off sale…"
              />
            </div>
          )}
        </section>
      )}

      {/* Tabs, in the address. */}
      <nav className="border-border-default mb-5 flex gap-1 overflow-x-auto border-b">
        {Object.entries(TABS).map(([key, label]) => {
          const active = key === tab;
          return (
            <Link
              key={key}
              href={`/admin/products/${product.slug}?tab=${key}`}
              aria-current={active ? 'page' : undefined}
              className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap ${
                active
                  ? 'border-accent text-fg font-medium'
                  : 'text-fg-muted hover:text-fg border-transparent'
              }`}
            >
              {label}
              {/* A dot on the tab that needs attention. */}
              {key === 'files' && !product.hasCurrentVersion && (
                <span className="bg-danger ml-1.5 inline-block size-1.5 rounded-full align-middle" />
              )}
              {/* How many bonuses this workbook gives away. */}
              {key === 'bonuses' && bonusCount > 0 && (
                <span className="bg-accent-subtle text-accent ml-1.5 rounded px-1.5 py-0.5 text-xs font-medium">
                  {bonusCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/*
        xl, not lg. The admin rail already takes 16rem, so at lg the
        left column lands around 27rem - wide enough to lay out, too
        narrow for the upload controls inside it, which then wrap into
        a stack of two-word buttons. Below xl the rail drops underneath
        and the forms get the whole width.
      */}
      {/*
        The story tab is the exception: it brings its own rail - the map
        of where each block lands on the page - so it takes the full
        width and the product aside stands down. Nesting its two columns
        inside this grid's left column made three, and at that width the
        block rows lost their titles to `truncate` one character in.
      */}
      <div
        className={
          tab === 'story' || tab === 'bonuses'
            ? ''
            : 'grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0'
        }
      >
        <div className="flex min-w-0 flex-col gap-5">
          {tab === 'details' &&
            (mayEdit ? (
              <ProductDetailsTab
                tracks={trackOptions}
                currency={currency}
                product={{
                  title: product.title,
                  slug: product.slug,
                  subtitle: product.subtitle,
                  level: product.level,
                  trackId: product.trackId,
                  amountCents: product.isFree ? null : product.amountCents,
                  downloadLimit: product.downloadLimit,
                  membersIncluded: product.membersIncluded,
                  stampDownloads: product.stampDownloads,
                }}
              />
            ) : (
              <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
                <h2 className="text-fg mb-1 text-base font-semibold">
                  Product details
                </h2>
                <p className="text-fg-muted text-sm">
                  Changing a workbook, or what it costs, needs the editor role.
                </p>
              </section>
            ))}

          {tab === 'story' &&
            (mayEdit ? (
              <ProductStoryEditor
                id={product.id}
                slug={product.slug}
                blocks={product.storyBlocks}
                legacyMarkdown={product.descriptionMd ?? ''}
                sources={storySources}
              />
            ) : (
              <section className="border-border-default bg-bg-raised text-fg-muted rounded-2xl border p-5 text-sm">
                Changing a workbook story needs the editor role.
              </section>
            ))}

          {tab === 'details' && (
            <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-fg text-base font-semibold">
                  Files &amp; thumbnail
                </h2>
                {!product.hasCurrentVersion && (
                  <span className="text-danger text-sm font-medium">
                    Main workbook missing
                  </span>
                )}
              </div>

              <p className="text-fg-muted mb-4 text-sm">
                Buyers get every file, in this order. Each one is virus-scanned
                before it goes live.
              </p>

              {/*
                The upload form calls requireEditor itself. This check
                only decides whether to draw it - a route handler is a
                URL anybody can post to, so the real defence is there.
              */}
              {mayEdit && (
                <VersionUpload
                  slug={product.slug}
                  requiresAnswerSheet={product.includesAnswerSheet}
                />
              )}

              {mayEdit && (
                <div className="border-border-default mt-5 border-t pt-5">
                  <h3 className="text-fg mb-1 text-sm font-semibold">
                    Thumbnail
                  </h3>
                  <p className="text-fg-muted mb-3 text-sm">
                    {product.thumbnailKey
                      ? 'Shown on the store, in the cart and in buyers’ libraries.'
                      : 'No image uploaded, so the store shows a cover made from the track colour. JPG, PNG or WebP, portrait 3 : 4, at least 900 × 1200.'}
                  </p>
                  <ThumbnailUpload
                    slug={product.slug}
                    hasThumbnail={Boolean(product.thumbnailKey)}
                  />
                </div>
              )}
            </section>
          )}

          {tab === 'files' && mayEdit && (
            <ProductFileSlots
              slug={product.slug}
              hasRelease={product.versions.some((version) => version.isCurrent)}
              files={releaseFiles.map((file) => ({
                id: file.id,
                role: file.role,
                label: file.label,
                filename: file.filename,
                fileSizeBytes: file.fileSizeBytes,
                audience: file.audience,
              }))}
            />
          )}

          {tab === 'files' && (
            <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
              <h2 className="text-fg mb-1 text-base font-semibold">Versions</h2>
              <p className="text-fg-muted mb-4 text-sm">
                Every upload, newest first. Replacing a file gives everyone who
                owns the workbook the new version free.
              </p>
              {product.versions.length === 0 ? (
                <p className="border-border-default text-fg-muted mt-4 rounded-xl border border-dashed p-4 text-sm">
                  Nothing uploaded yet. Buyers get nothing until the main
                  workbook is here — it becomes version 1.0.
                </p>
              ) : (
                <ul className="mt-4 flex list-none flex-col gap-2 p-0">
                  {product.versions.map((version) => (
                    <li
                      key={version.id}
                      className="border-border-default flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-fg text-sm font-medium">
                          {version.versionLabel}
                          {version.isCurrent && (
                            <span className="text-success ml-2 text-xs font-semibold">
                              current
                            </span>
                          )}
                        </p>
                        <p className="text-fg-muted mt-0.5 text-xs">
                          {version.pageCount ?? '?'} pages ·{' '}
                          {size(version.fileSizeBytes)} · added{' '}
                          {when.format(version.createdAt)}
                          {version.answerSheetFilename
                            ? ` · answer sheet: ${version.answerSheetFilename}`
                            : ''}
                        </p>
                      </div>
                      {!version.isCurrent && mayEdit && (
                        <CatalogueActions
                          slug={product.slug}
                          promote={{
                            id: version.id,
                            label: version.versionLabel,
                          }}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {tab === 'sales' && (
            <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
              <h2 className="text-fg mb-1 text-base font-semibold">Sales</h2>
              <p className="text-fg-muted mb-4 text-sm">
                The last thirty days. The figures on the right are the same
                ones.
              </p>
              <p className="text-fg text-sm">
                {stats.sold === 0
                  ? 'Nobody has bought this in the last thirty days.'
                  : `${stats.sold} sold, bringing in ${format(money(stats.revenueCents, currency))}.`}
                {stats.failedCheckouts > 0 &&
                  ` ${stats.failedCheckouts} checkout${
                    stats.failedCheckouts === 1 ? '' : 's'
                  } failed — those are people who tried to pay and could not.`}
              </p>
              <Link
                href={`/admin/orders?q=${encodeURIComponent(product.title)}`}
                className="text-accent mt-3 inline-block text-sm hover:underline"
              >
                Open its orders →
              </Link>
            </section>
          )}

          {tab === 'reviews' && (
            <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
              <h2 className="text-fg mb-1 text-base font-semibold">Reviews</h2>
              <p className="text-fg-muted mb-4 text-sm">
                {stats.reviews === 0
                  ? 'No reviews in the last thirty days.'
                  : `${stats.reviews} review${stats.reviews === 1 ? '' : 's'} in the last thirty days.`}
              </p>
              <Link
                href="/admin/reviews"
                className="text-accent text-sm hover:underline"
              >
                Moderate reviews →
              </Link>
            </section>
          )}

          {tab === 'history' && (
            <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
              <h2 className="text-fg mb-1 text-base font-semibold">History</h2>
              <p className="text-fg-muted mb-4 text-sm">
                Every change recorded against this workbook. Entries can never
                be edited or deleted.
              </p>
              <Link
                href="/admin/audit"
                className="text-accent text-sm hover:underline"
              >
                Open the full audit log →
              </Link>
            </section>
          )}

          {/* Archiving sits at the bottom, away from everything else. */}
          {mayEdit && tab === 'details' && product.status !== 'archived' && (
            <section className="border-border-default rounded-2xl border border-dashed p-5">
              <h2 className="text-fg mb-1 text-sm font-semibold">
                Archive this workbook
              </h2>
              <p className="text-fg-muted mb-3 text-sm">
                Removes it from the store. People who already bought it keep
                their copy.
              </p>
              <StatusButton
                slug={product.slug}
                status="archived"
                label="Archive"
                busyLabel="Archiving…"
                tone="danger"
              />
            </section>
          )}

          {tab === 'bonuses' &&
            (mayEdit && bonusData ? (
              <ProductBonusesTab
                slug={product.slug}
                currency={currency}
                workbookPriceCents={product.amountCents ?? null}
                bonuses={bonusData.rows.map((row) => ({
                  id: row.id,
                  kind: row.kind,
                  title: row.title,
                  oneLiner: row.oneLiner,
                  worthCents: row.worthCents,
                  ebookId: row.ebookId,
                  productSlug: row.productSlug,
                  filename: row.filename,
                  fileSizeBytes: row.fileSizeBytes,
                  alsoOnOtherProducts: row.alsoOnOtherProducts,
                }))}
                settings={{
                  enabled: bonusData.settings.enabled,
                  audience: bonusData.settings.audience,
                  showWorth: bonusData.settings.showWorth,
                  /* The input wants YYYY-MM-DD, and a Date does not
                     survive the trip to a client component as one. */
                  endsAt:
                    bonusData.settings.endsAt?.toISOString().slice(0, 10) ??
                    null,
                  revokeOnRefund: bonusData.settings.revokeOnRefund,
                }}
                library={bonusData.library.map((ebook) => ({
                  id: ebook.id,
                  title: ebook.title,
                  worthCents: ebook.worthCents,
                  usedOnProducts: ebook.usedOnProducts,
                }))}
                giveable={bonusData.giveable}
              />
            ) : (
              <section className="border-border-default bg-bg-raised text-fg-muted rounded-2xl border p-5 text-sm">
                Changing a workbook’s free bonuses needs the editor role.
              </section>
            ))}
        </div>

        {tab !== 'story' && tab !== 'bonuses' && (
          <ProductAside
            slug={product.slug}
            title={product.title}
            type={product.type}
            colourToken={product.trackColourToken ?? undefined}
            amountCents={product.amountCents}
            currency={product.currency}
            membersIncluded={product.membersIncluded}
            stats={stats}
            changes={changes}
          />
        )}
      </div>
    </>
  );
}
