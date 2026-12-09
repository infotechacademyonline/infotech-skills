/**
 * cancelled/page.tsx
 * Where Stripe sends a customer who backed out of paying.
 * Reached by: the cancel_url built in checkout.service.ts.
 *
 * Nothing to undo here. The pending order stays exactly as it is, and
 * `listStalePending` sweeps it later - there is no DELETE on this path,
 * deliberately. A page reached by a browser redirect is not evidence of
 * anything, and letting it delete rows would hand anyone who can type a
 * URL a way to remove other people's orders.
 *
 * The copy also avoids blaming the customer. "Cancelled" covers a changed
 * mind, a declined card, a closed tab and a lost connection, and we cannot
 * tell which from here.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Checkout cancelled',
  robots: { index: false, follow: false },
};

/*
 * Rendered per request, even though every word on it is a constant.
 *
 * Without this the page is fully static, so Next prerenders it during
 * `next build` - and prerendering it runs the `(store)` layout, which
 * queries the database for the header's track navigation. That turns
 * `pnpm build` into something that needs a live database, which it is not
 * supposed to be: CI builds the image with no Postgres anywhere, and the
 * build failed there with ECONNREFUSED on port 5432 while passing locally,
 * purely because a database happened to be running on the laptop.
 *
 * Every other page under `(store)` is already per-request or
 * revalidate-based - `generateStaticParams` on the product route returns
 * an empty array for the same reason - so this was the only statically
 * exported page in the group, and the only one dragging the layout's query
 * into build time. The cost of rendering it per request is nil: the layout
 * runs that query on every request to every other page anyway.
 */
export const dynamic = 'force-dynamic';

export default function CheckoutCancelledPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-16 sm:px-6">
      <Card className="flex flex-col gap-6 p-8">
        <h1 className="text-2xl font-semibold">Checkout cancelled</h1>
        <p className="text-fg-muted text-sm">
          You have not been charged. Nothing was added to your library, and the
          workbook is still waiting whenever you want it.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href="/shop"
            className={buttonClasses('primary', 'default', 'flex-1', 'pill')}
          >
            Back to the shop
          </Link>
          <Link
            href="/account/library"
            className={buttonClasses('secondary', 'default', 'flex-1', 'pill')}
          >
            My library
          </Link>
        </div>
      </Card>
    </main>
  );
}
