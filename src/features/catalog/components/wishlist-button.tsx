'use client';

import { Heart } from 'lucide-react';
import { useEffect, useState } from 'react';

const WISHLIST_KEY = 'isk-wishlist-v1';

function readWishlist(): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(WISHLIST_KEY) ?? '[]');
    return Array.isArray(value) &&
      value.every((item) => typeof item === 'string')
      ? value
      : [];
  } catch {
    return [];
  }
}

export function WishlistButton({ productId }: { productId: string }) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(readWishlist().includes(productId));
  }, [productId]);

  function toggle() {
    const current = readWishlist();
    const next = current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    window.localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
    setSaved(next.includes(productId));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={saved}
      aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
      className="border-border-default text-fg hover:border-accent hover:text-accent inline-flex items-center justify-center rounded-full border p-2.5 transition-colors"
    >
      <Heart
        className="size-4"
        fill={saved ? 'currentColor' : 'none'}
        aria-hidden="true"
      />
    </button>
  );
}
