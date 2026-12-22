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
import { ProductAside } from '@/features/admin/components/product-aside';
import { ProductStoryEditor } from '@/features/admin/components/product-story-editor';
import { StatusButton } from '@/features/admin/components/status-button';
import { ProductEditor } from '@/features/admin/product-editor';
import { canEditCatalog } from '@/features/admin/roles';
import { adminProducts } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import {
  readProductChanges,
  readProductStats,
} from '@/features/admin/server/product-insight';
import { ThumbnailUpload } from '@/features/admin/thumbnail-upload';
import { VersionUpload } from '@/features/admin/version-upload';
import { ProductCover } from '@/features/catalog/components/product-cover';
import { LEVEL_LABELS } from '@/features/catalog/labels';
import { format, money } from '@/lib/money';

export const metadata: Metadata = { title: 'Product' };
export const dynamic = 'force-dynamic';

const TABS = {
  details: 'Details',
  files: 'Files & versions',
  story: 'Product story',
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

/**
 * What a member pays to own a workbook they can already read.
 *
 * Thirty per cent, stated once here. It belongs in Settings, which has
 * no table behind it yet; naming it in one place means there is a
 * single line to change when that arrives, instead of a hunt for
 * whichever files multiplied by 0.7.
 */
const MEMBER_DISCOUNT = 0.3;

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

  const [stats, changes] = await Promise.all([
    readProductStats(db, product.id),
    readProductChanges(db, product.id),
  ]);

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
        <span className="text-fg min-w-0 max-w-full truncate font-medium">
          {product.title}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Link
            href={`/workbooks/${product.slug}`}
            className="rounded-xl border border-border-default bg-bg-raised px-3 py-2 text-xs font-semibold text-fg hover:border-accent sm:text-sm"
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

        <div className="flex shrink-0 flex-wrap gap-2">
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
                href={`/admin/products/${product.slug}?tab=files`}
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
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0">
        <div className="flex flex-col gap-5">
          {tab === 'details' && (
            <>
              <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
                <h2 className="text-fg mb-1 text-base font-semibold">
                  Product details
                </h2>
                <p className="text-fg-muted mb-4 text-sm">
                  What buyers see first on the store.
                </p>
                {mayEdit ? (
                  <ProductEditor
                    bare
                    product={{
                      id: product.id,
                      title: product.title,
                      slug: product.slug,
                      type: product.type,
                      subtitle: product.subtitle,
                      level: product.level,
                      isFree: product.isFree,
                      includesAnswerSheet: product.includesAnswerSheet,
                      amountCents: product.amountCents,
                    }}
                  />
                ) : (
                  <p className="text-fg-muted text-sm">
                    Changing a workbook needs the editor role.
                  </p>
                )}
              </section>

              <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
                <h2 className="text-fg mb-1 text-base font-semibold">
                  Pricing &amp; access
                </h2>
                <p className="text-fg-muted mb-4 text-sm">
                  Stripe charges the buyer. You set the price here.
                </p>

                <dl className="grid gap-3 sm:grid-cols-3 [&>*]:min-w-0">
                  <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
                    <dt className="text-fg-muted text-xs">Price</dt>
                    <dd className="text-fg mt-0.5 text-lg font-semibold">
                      {product.amountCents === null
                        ? '—'
                        : format(money(product.amountCents, currency))}
                    </dd>
                  </div>
                  <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
                    <dt className="text-fg-muted text-xs">
                      Member price to own
                    </dt>
                    <dd className="text-accent mt-0.5 text-lg font-semibold">
                      {product.amountCents === null || !product.membersIncluded
                        ? '—'
                        : format(
                            money(
                              Math.round(
                                product.amountCents * (1 - MEMBER_DISCOUNT),
                              ),
                              currency,
                            ),
                          )}
                    </dd>
                  </div>
                  <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
                    <dt className="text-fg-muted text-xs">
                      Downloads per purchase
                    </dt>
                    <dd className="text-fg mt-0.5 text-lg font-semibold">
                      {product.downloadLimit ?? 'No limit'}
                    </dd>
                  </div>
                </dl>

                <p className="text-fg-subtle mt-3 text-xs">
                  {product.membersIncluded
                    ? `Members read it online and pay ${MEMBER_DISCOUNT * 100}% less to own it.`
                    : 'Not included in membership.'}{' '}
                  Edit price, download limit and membership from the catalogue
                  list.
                </p>
              </section>
            </>
          )}

          {tab === 'story' &&
            (mayEdit ? (
              <ProductStoryEditor
                id={product.id}
                slug={product.slug}
                description={product.descriptionMd ?? ''}
              />
            ) : (
              <section className="rounded-2xl border border-border-default bg-bg-raised p-5 text-sm text-fg-muted">
                Changing a workbook story needs the editor role.
              </section>
            ))}

          {tab === 'files' && (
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
        </div>

        <ProductAside
          slug={product.slug}
          title={product.title}
          type={product.type}
          amountCents={product.amountCents}
          currency={product.currency}
          membersIncluded={product.membersIncluded}
          stats={stats}
          changes={changes}
        />
      </div>
    </>
  );
}
