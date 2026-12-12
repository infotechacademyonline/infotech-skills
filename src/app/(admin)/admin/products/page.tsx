/**
 * (admin)/admin/products/page.tsx
 * The catalogue at a glance, and the one state that must never go
 * unnoticed: published with nothing to deliver.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { adminProducts } from '@/features/admin/server';
import { requireStaff } from '@/features/admin/server/guard';
import { format, money } from '@/lib/money';

export const metadata: Metadata = { title: 'Products' };
export const dynamic = 'force-dynamic';

function price(
  cents: number | null,
  currency: string | null,
  isFree: boolean,
): string {
  if (isFree) return 'Free';
  if (cents === null) return 'No active price';
  if ((currency ?? 'USD').toUpperCase() !== 'USD') {
    return `${(cents / 100).toFixed(2)} ${(currency ?? '').toUpperCase()}`;
  }

  return format(money(cents));
}

export default async function ProductsPage() {
  await requireStaff();

  const products = await adminProducts().list();

  return (
    <>
      <h1 className="text-fg mb-2 text-2xl font-bold tracking-tight">
        Products
      </h1>
      <p className="text-fg-muted mb-6 text-sm">
        Everything in the catalogue, published or not. Writing the copy and
        setting prices are still terminal jobs; what can be changed here is
        whether something is on sale and which file buyers receive.
      </p>

      {products.length === 0 ? (
        <Card className="p-6">
          <p className="text-fg text-sm font-semibold">
            Nothing in the catalogue
          </p>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-2 p-0">
          {products.map((product) => (
            <li key={product.id}>
              <Link href={`/admin/products/${product.slug}`} className="block">
                <Card className="hover:border-accent p-4 transition-colors">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-fg text-sm font-semibold">
                      {product.title}
                    </p>
                    <span className="text-fg-subtle text-xs">
                      {price(
                        product.amountCents,
                        product.currency,
                        product.isFree,
                      )}
                    </span>
                  </div>

                  <p className="text-fg-muted mt-1 text-xs">
                    <span className="font-mono">{product.status}</span> ·{' '}
                    <span className="font-mono">{product.slug}</span> ·{' '}
                    {product.versionCount === 0
                      ? 'no versions'
                      : `${product.versionCount} version${product.versionCount === 1 ? '' : 's'}`}
                  </p>

                  {/*
                    Said loudly, because it is the worst state the shop
                    can be in: a customer can pay and receive nothing,
                    and the first anybody usually hears of it is an
                    email from them.
                  */}
                  {product.status === 'published' &&
                    !product.hasCurrentVersion && (
                      <p className="text-danger mt-2 text-xs font-medium">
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
