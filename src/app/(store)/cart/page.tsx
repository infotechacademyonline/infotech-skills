'use client';

/**
 * cart/page.tsx
 * A lightweight browser cart for digital products.
 *
 * Nothing here is authoritative: titles and displayed totals are snapshots
 * for a friendly cart. The server receives only product ids and prices the
 * basket again before creating the Stripe session.
 */
import Link from 'next/link';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ProductCover } from '@/features/catalog/components/product-cover';
import type { CheckoutFormState } from '@/features/checkout';
import {
  CART_UPDATED_EVENT,
  type CartItemDraft,
  readCart,
  writeCart,
} from '@/features/checkout/components/add-to-cart-button';
import { startGuestCheckoutAction } from '@/features/checkout/server/guest-checkout.actions';

const EMPTY: CheckoutFormState = {};

export const dynamic = 'force-dynamic';

export default function CartPage() {
  const [items, setItems] = useState<CartItemDraft[]>([]);
  const [email, setEmail] = useState('');
  const [state, action, pending] = useActionState(
    startGuestCheckoutAction,
    EMPTY,
  );

  useEffect(() => {
    const sync = () => setItems(readCart());
    sync();
    window.addEventListener(CART_UPDATED_EVENT, sync);
    return () => window.removeEventListener(CART_UPDATED_EVENT, sync);
  }, []);

  const totalCents = useMemo(
    () => items.reduce((total, item) => total + (item.amountCents ?? 0), 0),
    [items],
  );

  function remove(productId: string) {
    const next = items.filter((item) => item.productId !== productId);
    writeCart(next);
    setItems(next);
  }

  return (
    <main className="bg-bg-sunken min-h-full">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="mb-8">
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            Your cart
          </p>
          <h1 className="font-display text-fg mt-2 text-4xl font-extrabold tracking-tight">
            Ready when you are.
          </h1>
          <p className="text-fg-muted mt-2 max-w-2xl text-sm">
            Add several products and pay once. Final prices are checked again on
            the server before payment.
          </p>
        </div>

        {items.length === 0 ? (
          <Card className="flex flex-col items-start gap-4 p-8">
            <h2 className="text-fg text-xl font-semibold">
              Your cart is empty
            </h2>
            <p className="text-fg-muted text-sm">
              Browse the marketplace and add the resources you want to own.
            </p>
            <Link
              href="/shop"
              className={buttonClasses('primary', 'default', undefined, 'pill')}
            >
              Explore products
            </Link>
          </Card>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
            <Card className="overflow-hidden rounded-3xl p-0">
              <ul className="divide-border-default divide-y">
                {items.map((item) => (
                  <li
                    key={item.productId}
                    className="flex items-center justify-between gap-4 p-5"
                  >
                    <div className="bg-accent-subtle size-16 shrink-0 overflow-hidden rounded-xl p-2">
                      <ProductCover
                        slug={item.slug}
                        title={item.title}
                        type="product"
                      />
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={`/products/${item.slug}`}
                        className="text-fg hover:text-accent block truncate text-sm font-semibold"
                      >
                        {item.title}
                      </Link>
                      <p className="text-fg-muted mt-1 text-xs">
                        {item.priceLabel} · lifetime access
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(item.productId)}
                      className="text-fg-muted hover:text-danger shrink-0 text-xs underline underline-offset-4"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <div className="border-border-default flex items-center justify-between border-t p-5 text-sm">
                <span className="text-fg-muted">Subtotal shown</span>
                <span className="text-fg font-semibold">
                  ${(totalCents / 100).toFixed(2)} USD
                </span>
              </div>
            </Card>

            <Card className="rounded-3xl p-6 lg:sticky lg:top-24">
              <h2 className="text-fg text-lg font-semibold">Checkout</h2>
              <p className="text-fg-muted mt-1 text-sm">
                No account or password is needed. We use your email to connect
                the purchase to your library.
              </p>

              <form action={action} className="mt-5 flex flex-col gap-3">
                {items.map((item) => (
                  <input
                    key={item.productId}
                    type="hidden"
                    name="productId"
                    value={item.productId}
                  />
                ))}
                <label className="text-fg text-sm">
                  Email address
                  <input
                    type="email"
                    name="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    className="border-border-default bg-bg text-fg mt-1 w-full rounded-xl border px-3 py-2.5 text-sm"
                  />
                </label>
                <button
                  type="submit"
                  disabled={pending}
                  className={buttonClasses('primary', 'lg', 'w-full', 'pill')}
                >
                  {pending ? 'Opening secure checkout…' : 'Continue to payment'}
                </button>
                {state.error && (
                  <p role="alert" className="text-danger text-xs">
                    {state.error}
                  </p>
                )}
              </form>
            </Card>
          </div>
        )}
      </div>
    </main>
  );
}
