import type { Metadata } from 'next';
import Link from 'next/link';
import { ProductEditor } from '@/features/admin/product-editor';
import { requireStaff } from '@/features/admin/server/guard';
export const metadata: Metadata = { title: 'New product' };
export const dynamic = 'force-dynamic';
export default async function NewProductPage() {
  await requireStaff();
  return (
    <>
      <Link href="/admin/products" className="text-fg-muted text-sm">
        ← Products
      </Link>
      <div className="mx-auto mt-6 max-w-3xl">
        <ProductEditor />
      </div>
    </>
  );
}
