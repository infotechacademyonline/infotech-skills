'use client';

/**
 * filter-menu.tsx
 * A small drop-down of links, used for the track and level filters.
 *
 * Built on <details> so it works before React has hydrated and needs no
 * state to open. What <details> does NOT do is close: it stays open
 * when you click elsewhere, when you press Escape, and when the page
 * navigates underneath it. Two of them can sit open at once, over the
 * table they are meant to be filtering. That is what this adds, and the
 * reason this file is a client component at all.
 */

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';

export function FilterMenu({
  label,
  options,
  active,
}: {
  label: string;
  options: { label: string; href: string }[];
  /** Whether a filter is applied, so the button can say so. */
  active: boolean;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  const params = useSearchParams();

  /* Close once the chosen filter has actually been applied. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: the address changing is the signal
  useEffect(() => {
    if (box.current) box.current.open = false;
  }, [pathname, params]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      const el = box.current;
      if (el?.open && !el.contains(event.target as Node)) el.open = false;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      const el = box.current;
      if (el?.open) {
        el.open = false;
        /* Put focus back where it came from, or the next Tab starts
           from the top of the document. */
        el.querySelector('summary')?.focus();
      }
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <details ref={box} className="relative">
      <summary
        className={`border-border-default bg-bg-raised text-fg hover:border-accent inline-flex cursor-pointer list-none items-center gap-1.5 rounded-xl border px-3 py-2 text-sm transition-colors [&::-webkit-details-marker]:hidden ${
          active ? 'border-accent text-accent font-medium' : ''
        }`}
      >
        {label}
        <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
      </summary>

      <div className="border-border-default bg-bg-raised absolute z-30 mt-1 max-h-72 min-w-48 overflow-y-auto rounded-xl border p-1 shadow-lg">
        {options.map((option) => (
          <Link
            key={option.href}
            href={option.href}
            className="text-fg hover:bg-bg-sunken block rounded-lg px-3 py-2 text-sm whitespace-nowrap"
          >
            {option.label}
          </Link>
        ))}
      </div>
    </details>
  );
}
