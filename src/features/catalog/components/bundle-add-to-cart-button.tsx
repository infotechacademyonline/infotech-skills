'use client';

import { useEffect, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import {
  CART_UPDATED_EVENT,
  type CartItemDraft,
  readCart,
  writeCart,
} from '@/features/checkout/components/add-to-cart-button';

export function BundleAddToCartButton({
  items,
  label = 'Add pack to cart',
}: {
  items: CartItemDraft[];
  label?: string;
}) {
  const [added, setAdded] = useState(false);

  useEffect(() => {
    const sync = () => {
      const cart = readCart();
      setAdded(
        items.every((item) =>
          cart.some((entry) => entry.productId === item.productId),
        ),
      );
    };
    sync();
    window.addEventListener(CART_UPDATED_EVENT, sync);
    return () => window.removeEventListener(CART_UPDATED_EVENT, sync);
  }, [items]);

  function addBundle() {
    const cart = readCart();
    const existing = new Set(cart.map((item) => item.productId));
    writeCart([
      ...cart,
      ...items.filter((item) => !existing.has(item.productId)),
    ]);
    setAdded(true);
  }

  return (
    <button
      type="button"
      onClick={addBundle}
      className={buttonClasses('primary', 'default', undefined, 'pill')}
    >
      {added ? 'Pack added' : label}
    </button>
  );
}
