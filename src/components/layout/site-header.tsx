/**
 * site-header.tsx
 * The bar at the top of every public page: wordmark, navigation, sign in.
 * Called by: src/app/(store)/layout.tsx
 *
 * The skip link
 * -------------
 * The first focusable element on the page is "Skip to content". It is
 * invisible until focused, and it is not decoration: someone navigating by
 * keyboard would otherwise tab through every nav link on every page before
 * reaching the thing they came for. On the shop that is a dozen filter
 * links, each time. WCAG 2.2 calls this Bypass Blocks (2.4.1).
 *
 * It is first in the DOM, which is what makes it the first stop — so it
 * must stay at the top of this file's markup.
 *
 * No JavaScript
 * -------------
 * There is no burger menu, because there is no menu to hide: three links
 * fit on a phone. A burger would mean a client component, a state hook and
 * a focus trap to do it properly, in exchange for hiding navigation from
 * the people who most need it visible.
 */
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { cn } from '@/lib/cn';

const NAV_LINKS = [
  { href: '/shop', label: 'Workbooks' },
  /*
   * Both of these are phase 3. They are listed here as a single source so
   * that adding the real pages is a one-line change, not a hunt through
   * the markup — but they are not rendered until they exist. A nav link to
   * a 404 is worse than no nav link.
   */
] as const;

export function SiteHeader() {
  return (
    <header className="border-border-default bg-bg/85 sticky top-0 z-20 border-b backdrop-blur">
      <a
        href="#main"
        className={cn(
          /* Off-screen until focused, then it drops into view. */
          'absolute top-2 left-2 -translate-y-20 focus:translate-y-0',
          'bg-accent text-fg-on-accent rounded-md px-4 py-2 text-sm font-medium',
          'transition-transform duration-200',
        )}
      >
        Skip to content
      </a>

      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="text-fg text-base font-bold tracking-tight"
          /* No aria-label: the text IS the name, and a label would
             override it with something a screen reader reads instead. */
        >
          Infotech<span className="text-accent">Skills</span>
        </Link>

        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-fg-muted hover:bg-bg-sunken hover:text-fg rounded-md px-3 py-2 text-sm font-medium transition-colors duration-200"
            >
              {link.label}
            </Link>
          ))}
          <Link
            href="/shop"
            className={cn(buttonClasses('primary', 'sm'), 'ml-1')}
          >
            Browse
          </Link>
        </nav>
      </div>
    </header>
  );
}
