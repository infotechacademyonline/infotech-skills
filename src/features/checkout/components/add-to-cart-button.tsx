'use client';

/**
 * add-to-cart-button.tsx
 * Stores a product in the browser cart without trusting it for checkout.
 *
 * The cart is convenience state only. The server action receives the ids
 * again and re-prices them from Postgres before Stripe sees an amount.
 */
import { useEffect, useState } from 'react';
import {
  type ButtonSize,
  type ButtonVariant,
  buttonClasses,
} from '@/components/ui/button';

export interface CartItemDraft {
  productId: string;
  slug: string;
  title: string;
  priceLabel: string;
  amountCents: number | null;
}

export const CART_STORAGE_KEY = 'isk-cart-v1';
export const CART_UPDATED_EVENT = 'isk-cart-updated';

export function readCart(): CartItemDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(CART_STORAGE_KEY) ?? '[]',
    );
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItemDraft =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as CartItemDraft).productId === 'string' &&
        typeof (item as CartItemDraft).slug === 'string' &&
        typeof (item as CartItemDraft).title === 'string',
    );
  } catch {
    return [];
  }
}

export function writeCart(items: CartItemDraft[]) {
  window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(CART_UPDATED_EVENT));
}

export function AddToCartButton({
  item,
  size = 'lg',
  variant = 'secondary',
  className,
}: {
  item: CartItemDraft;
  size?: ButtonSize;
  variant?: ButtonVariant;
  className?: string;
}) {
  const [added, setAdded] = useState(false);

  useEffect(() => {
    setAdded(readCart().some((entry) => entry.productId === item.productId));
  }, [item.productId]);

  function add() {
    const cart = readCart();
    if (!cart.some((entry) => entry.productId === item.productId)) {
      writeCart([...cart, item]);
    }
    setAdded(true);
  }

  return (
    <button
      type="button"
      onClick={add}
      className={buttonClasses(
        variant,
        size,
        `w-full ${className ?? ''}`,
        'pill',
      )}
    >
      {added ? 'Added to cart' : 'Add to cart'}
    </button>
  );
}
