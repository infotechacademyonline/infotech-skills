import { ArrowUpRight, Package, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { adminProducts } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import { PRODUCT_TYPE_LABELS } from '@/features/catalog/labels';
import { format, money } from '@/lib/money';
export const metadata: Metadata = { title: 'Products' };
export const dynamic = 'force-dynamic';
function price(cents: number | null, currency: string | null, isFree: boolean) {
  if (isFree) return 'Free';
  if (cents === null) return 'No active price';
  return (currency ?? 'USD').toUpperCase() === 'USD'
    ? format(money(cents))
    : `${(cents / 100).toFixed(2)} ${(currency ?? '').toUpperCase()}`;
}
export default async function ProductsPage() {
  await requireStaff();
  const products = await adminProducts().list();
  return (
    <>
      <div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            Catalogue
          </p>
          <h1 className="text-fg mt-2 text-3xl font-bold tracking-tight">
            Products
          </h1>
          <p className="text-fg-muted mt-2 max-w-xl text-sm">
            Build, price, publish, and maintain the digital products your
            customers buy.
          </p>
        </div>
        <Link
          href="/admin/products/new"
          className="bg-accent text-fg-on-accent inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition-transform hover:-translate-y-0.5"
        >
          <Plus className="size-4" /> Add new product
        </Link>
      </div>
      {products.length === 0 ? (
        <Card className="border-accent/30 bg-accent-subtle p-8">
          <Package className="text-accent size-8" />
          <p className="text-fg mt-4 font-semibold">Start your catalogue</p>
          <p className="text-fg-muted mt-1 text-sm">
            Create your first digital product and add its delivery file.
          </p>
          <Link
            href="/admin/products/new"
            className="text-accent mt-4 inline-flex text-sm font-semibold"
          >
            Create product <ArrowUpRight className="ml-1 size-4" />
          </Link>
        </Card>
      ) : (
        <ul className="grid list-none gap-4 p-0 lg:grid-cols-2">
          {products.map((product) => (
            <li key={product.id}>
              <Link
                href={`/admin/products/${product.slug}`}
                className="group block h-full"
              >
                <Card className="group-hover:border-accent h-full p-5 transition-all group-hover:-translate-y-0.5 group-hover:shadow-md">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-fg text-base font-semibold">
                        {product.title}
                      </p>
                      <p className="text-fg-muted mt-1 line-clamp-1 text-xs">
                        {product.slug}
                      </p>
                    </div>
                    <ArrowUpRight className="text-fg-subtle size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        product.status === 'published' ? 'success' : 'neutral'
                      }
                    >
                      {product.status}
                    </Badge>
                    <Badge tone="neutral">
                      {PRODUCT_TYPE_LABELS[product.type] ?? product.type}
                    </Badge>
                    <span className="text-fg text-sm font-semibold">
                      {price(
                        product.amountCents,
                        product.currency,
                        product.isFree,
                      )}
                    </span>
                    <span className="text-fg-muted text-xs">
                      {product.versionCount} version
                      {product.versionCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  {product.status === 'published' &&
                    !product.hasCurrentVersion && (
                      <p className="text-danger mt-4 text-xs font-medium">
                        On sale with no current version — a buyer would get
                        nothing.
                      </p>
                    )}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
