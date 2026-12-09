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
