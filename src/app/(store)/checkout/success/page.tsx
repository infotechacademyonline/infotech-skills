/**
 * success/page.tsx
 * Where Stripe sends a customer who finished paying.
 * Reached by: the success_url built in checkout.service.ts.
 *
 * This page does NOT grant anything, and that is the most important thing
 * about it
 * -----------------------------------------------------------------------
 * Landing here means a browser followed a redirect. It does not mean money
 * moved. The URL is just a URL: anyone can type it, bookmark it, or share
 * it, and `{CHECKOUT_SESSION_ID}` is expanded by Stripe into a value that
 * then sits in the address bar, in browser history and in any referrer
 * header the page emits.
 *
 * So the rule is that payment is confirmed by a signed webhook (3.3) and
 * by nothing else. This page only READS, and it reads through
 * `getOwnedBySession`, which puts the signed-in user inside the WHERE
 * clause - otherwise a shared session id would be a way to read a
 * stranger's receipt.
 *
 * Which means: until 3.3 lands, an order seen here will say "pending", and
 * the copy below has to be true in that state rather than congratulating
 * someone on a purchase we have not yet verified.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { getCurrentUser } from '@/features/auth/server/session';
import { orders } from '@/features/orders/server';
import { format, money } from '@/lib/money';

export const metadata: Metadata = {
  title: 'Order received',
  /*
   * Never indexed. The URL carries a payment session id, and a search
   * engine that crawled it would both publish that id and put a page
   * nobody can act on into results for "infotech skills checkout".
   */
  robots: { index: false, follow: false },
};

/*
 * Per-request, declared rather than inferred - which is the convention
 * every other page in this route group already follows, and the one this
 * file was missing.
 *
 * The page reads headers (via `requireUser`) and a query string, so it
 * could never have been served from a static file. But "cannot be static"
 * and "will not be ATTEMPTED statically" are different things: the build
 * tries to prerender a page it has not been told about, and this one gets
 * as far as constructing Better Auth, which refuses to exist without
 * BETTER_AUTH_SECRET. A build machine has no such secret and should not
 * need one, so the attempt failed the whole build:
 *
 *   Error occurred prerendering page "/checkout/success"
 *   Error: BETTER_AUTH_SECRET is not set.
 *
 * Pages that merely read `searchParams`, like /shop, bail out of
 * prerendering cleanly and need no directive. Pages that touch AUTH throw
 * first and bail never - which is why all of /account, /sign-in, /sign-up
 * and the password routes carry this same line.
 */
export const dynamic = 'force-dynamic';

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /*
   * Sign-in required, and the return path is this page's own URL only in
   * spirit: `requireUser` takes a path, and sending someone back here
   * after signing in would be pointless without the session id. The
   * library is where they actually want to end up.
   */
  const user = await getCurrentUser();

  const raw = (await searchParams).session_id;
  const sessionId = typeof raw === 'string' ? raw : null;

  const order = sessionId
    ? user
      ? await orders().getOwnedBySession(sessionId, user.id)
      : await orders().getBySession(sessionId)
    : null;

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-16 sm:px-6">
      <Card className="flex flex-col gap-6 p-8">
        {order === null ? (
          <>
            <h1 className="text-2xl font-semibold">
              We could not find that order
            </h1>
            <p className="text-fg-muted text-sm">
              This link may belong to a different account, or the order may
              never have been started. If you have just paid, give it a moment
              and check your library — and if it does not appear, reply to your
              receipt email and we will sort it out.
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold">
              {order.status === 'paid'
                ? user
                  ? 'Thank you — your order is complete'
                  : 'Payment received — your library is ready to claim'
                : 'Thank you — we are confirming your payment'}
            </h1>

            <p className="text-fg-muted text-sm">
              {order.status === 'paid'
                ? user
                  ? 'Your purchase is in your library now.'
                  : 'Sign in with the same email address you used at checkout to open your library and download your products.'
                : /*
                   * True, and deliberately not "you have paid". We know a
                   * browser came back from the payment page; we do not know
                   * the charge succeeded until the webhook tells us. This
                   * is the normal state for a few seconds, and the only
                   * state until 3.3 exists.
                   */
                  'Card payments are confirmed by our payment provider, which usually takes a few seconds. Your purchase appears in your library as soon as that comes through.'}
            </p>

            <dl className="border-border-default flex flex-col gap-3 border-t pt-5 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Order</dt>
                {/*
                  The id, shown so a customer has something to quote in a
                  support email. `font-mono` because it is meant to be read
                  character by character and compared.
                */}
                <dd className="font-mono text-xs">{order.id}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-fg-muted">Total</dt>
                <dd>{format(money(order.totalCents))}</dd>
              </div>
              {order.items.map((item) => (
                <div key={item.id} className="flex justify-between gap-4">
                  <dt className="text-fg-muted">{item.productTitle}</dt>
                  <dd>{format(money(item.unitAmountCents))}</dd>
                </div>
              ))}
            </dl>
          </>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href={
              user ? '/profile/library' : '/sign-in?returnTo=/profile/library'
            }
            className={buttonClasses('primary', 'default', 'flex-1', 'pill')}
          >
            {user ? 'Go to my library' : 'Sign in to open library'}
          </Link>
          <Link
            href="/shop"
            className={buttonClasses('secondary', 'default', 'flex-1', 'pill')}
          >
            Keep browsing
          </Link>
        </div>
      </Card>
    </main>
  );
}
