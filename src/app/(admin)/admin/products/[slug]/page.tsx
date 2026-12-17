/**
 * (admin)/admin/products/[slug]/page.tsx
 * One workbook: whether it is on sale, and which file buyers receive.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { CatalogueActions } from '@/features/admin/catalogue-actions';
import { ProductEditor } from '@/features/admin/product-editor';
import { canEditCatalog } from '@/features/admin/roles';
import { adminProducts } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import { ThumbnailUpload } from '@/features/admin/thumbnail-upload';
import { VersionUpload } from '@/features/admin/version-upload';
import { PRODUCT_TYPE_LABELS } from '@/features/catalog/labels';

export const metadata: Metadata = { title: 'Product' };
export const dynamic = 'force-dynamic';

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

function size(bytes: number | null): string {
  if (bytes === null) return 'size unknown';
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const staff = await requireStaff();
  const { slug } = await params;

  const product = await adminProducts().detail(slug);

  if (!product) notFound();

  const mayEdit = canEditCatalog(staff.role);

  return (
    <>
      <Link href="/admin/products" className="text-fg-muted text-xs">
        ← All products
      </Link>
      <h1 className="text-fg mt-2 mb-1 text-2xl font-bold tracking-tight">
        {product.title}
      </h1>
      <p className="text-fg-muted mb-6 text-sm">
        <span className="font-mono">{product.slug}</span> ·{' '}
        <span className="font-mono">{product.status}</span> · {product.level} ·{' '}
        {PRODUCT_TYPE_LABELS[product.type] ?? product.type}
      </p>
      {mayEdit && (
        <ProductEditor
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
      )}
      {product.status === 'published' && !product.hasCurrentVersion && (
        <Card className="border-danger mb-4 p-4">
          <p className="text-danger text-sm font-medium">
            On sale with no current version
          </p>
          <p className="text-fg-muted mt-1 text-xs">
            Somebody can buy this and receive nothing. Promote a version below,
            or take it off sale.
          </p>
        </Card>
      )}
      {mayEdit ? (
        <CatalogueActions slug={product.slug} status={product.status} />
      ) : (
        <Card className="mb-6 p-4">
          <p className="text-fg-muted text-xs">
            Changing what is on sale needs the editor role.
          </p>
        </Card>
      )}
      {mayEdit && (
        <ThumbnailUpload
          slug={product.slug}
          hasThumbnail={Boolean(product.thumbnailKey)}
        />
      )}
      <h2 className="text-fg mt-8 mb-2 text-sm font-semibold">Versions</h2>
      {/*
        Editors only, and the check is a courtesy rather than the
        defence - the endpoint behind this form calls requireEditor
        itself, because a route handler is a URL anybody can post to.
      */}
      {mayEdit && (
        <VersionUpload
          slug={product.slug}
          requiresAnswerSheet={product.includesAnswerSheet}
        />
      )}
      {product.versions.length === 0 ? (
        <Card className="p-5">
          <p className="text-fg-muted text-xs">
            Nothing published yet. Upload a file above, or use{' '}
            <code>pnpm workbook:publish --as you@example.com</code>.
          </p>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-2 p-0">
          {product.versions.map((version) => (
            <li key={version.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-fg text-sm font-medium">
                    {version.versionLabel}
                    {version.isCurrent && (
                      <span className="text-accent ml-2 text-xs font-semibold">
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
                    {version.changelog ? ` · ${version.changelog}` : ''}
                  </p>
                </div>

                {!version.isCurrent && mayEdit && (
                  <CatalogueActions
                    slug={product.slug}
                    promote={{ id: version.id, label: version.versionLabel }}
                  />
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
