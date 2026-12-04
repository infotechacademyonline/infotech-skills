/**
 * pagination.tsx
 * Previous / next links and a "page 2 of 3" readout.
 * Called by: the /shop page.
 *
 * Links again, not buttons, for the same reason as the filters: page 2
 * should be a real URL. Note `rel="prev"` and `rel="next"`, which tell a
 * crawler these pages are a sequence rather than near-duplicate content.
 *
 * When there is nothing to page through, the component renders nothing
 * rather than a disabled pager. An empty control is still something a
 * keyboard user has to tab past.
 */
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import type { ShopFilters } from '../schemas';
import { shopHref } from '../url';

export function Pagination({
  filters,
  page,
  pageCount,
}: {
  filters: ShopFilters;
  page: number;
  pageCount: number;
}) {
  if (pageCount <= 1) {
    return null;
  }

  const hasPrev = page > 1;
  const hasNext = page < pageCount;

  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-4 pt-2"
    >
      {hasPrev ? (
        <Link
          href={shopHref(filters, { page: page - 1 })}
          rel="prev"
          className={buttonClasses('secondary', 'sm')}
        >
          ← Previous
        </Link>
      ) : (
        /* An empty span holds the layout so "next" does not jump left on
           page 1. aria-hidden keeps it out of the accessibility tree. */
        <span aria-hidden="true" />
      )}

      <p className="text-fg-muted text-sm" aria-live="polite">
        Page {page} of {pageCount}
      </p>

      {hasNext ? (
        <Link
          href={shopHref(filters, { page: page + 1 })}
          rel="next"
          className={buttonClasses('secondary', 'sm')}
        >
          Next →
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
    </nav>
  );
}
