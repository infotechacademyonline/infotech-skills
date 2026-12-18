/**
 * site-header.tsx
 * The bar at the top of every public page.
 * Called by: src/app/(store)/layout.tsx
 *
 * Still a server component. It awaits the tracks for the nav and hands them
 * to the interactive mobile drawer. That split is the point of the App
 * Router: the interactive part ships JavaScript, the rest does not.
 *
 * The skip link is the first focusable element on the page. It is
 * invisible until focused, and it is not decoration: without it a
 * keyboard user tabs through the whole header, and on the shop a dozen
 * filter links, before reaching what they came for - on every page, every
 * time. WCAG 2.2 calls this Bypass Blocks (2.4.1).
 */

import { cn } from 'cn';
import { Search, ShoppingCart } from 'lucide-react';
import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { MobileNav } from '@/components/layout/mobile-nav';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { buttonClasses } from '@/components/ui/button';
import { AccountMenu } from '@/features/auth';
import { catalog } from '@/features/catalog/server';

export async function SiteHeader() {
  const tracks = await catalog().getTracks();

  return (
    <header
      className={cn(
        'border-border-default sticky top-0 z-20 border-b',
        /* Translucent with a blur, so content scrolling underneath is
           hinted at rather than hidden behind a solid bar. */
        'bg-navy-900 text-on-navy border-white/10',
      )}
    >
      <a
        href="#main"
        className={cn(
          'absolute top-2 left-2 -translate-y-24 focus:translate-y-0',
          'bg-accent text-fg-on-accent z-50 rounded-md px-4 py-2 text-sm font-medium',
          'transition-transform duration-200',
        )}
      >
        Skip to content
      </a>

      <div className="mx-auto flex min-h-16 w-full max-w-6xl items-center gap-2 px-3 sm:gap-4 sm:px-6">
        <Link href="/" aria-label="Infotech Skills, home">
          <Logo onNavy />
        </Link>

        <nav
          aria-label="Main"
          className="ml-4 hidden items-center gap-1 lg:flex"
        >
          <Link
            href="/shop"
            className="text-on-navy-muted hover:text-on-navy rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
          >
            Shop
          </Link>
          <Link
            href="/shop"
            className="text-on-navy-muted hover:text-on-navy rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
          >
            Tracks
          </Link>
          <Link
            href="/bundles"
            className="text-on-navy-muted hover:text-on-navy rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
          >
            Bundles
          </Link>
          <Link
            href="/pricing"
            className="text-on-navy-muted hover:text-on-navy rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200 hover:bg-white/10"
          >
            Pricing
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <form
            action="/shop"
            method="get"
            className="relative hidden md:block"
          >
            <Search
              className="text-on-navy-subtle pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="site-search" className="sr-only">
              Search products
            </label>
            <input
              id="site-search"
              name="q"
              placeholder="Search workbooks"
              className="text-on-navy placeholder:text-on-navy-subtle focus:border-cobalt-300 h-11 w-56 rounded-xl border border-white/10 bg-white/5 pr-3 pl-9 text-sm transition outline-none sm:w-64"
            />
          </form>
          <Link
            href="/cart"
            className="text-on-navy inline-flex size-11 items-center justify-center rounded-xl border border-white/10 transition-colors hover:bg-white/10"
            aria-label="Open cart"
            title="Open cart"
          >
            <ShoppingCart className="size-5" aria-hidden="true" />
          </Link>
          {/*
            The only part of the header that knows who you are, and it asks
            the browser rather than the server on purpose — see the comment
            at the top of account-menu.tsx. Keeping that read out of this
            server component is what lets the home page, the shop and all
            nineteen product pages stay cacheable.
          */}
          {/*
            Back in the header. The buyer redesign took it out, and
            nothing else renders it - a grep for ThemeToggle across src
            found only this import and its own test - so light/dark
            switching was unreachable from every page on the site.

            The new design puts an Appearance control on the staff
            profile page. That is a different thing: it would cover
            staff, on one screen, and leave every shopper without one.
            When a buyer-facing home for it exists, this can move.
          */}
          <ThemeToggle />
          <AccountMenu />
          <Link
            href="/shop"
            className={cn(
              buttonClasses('primary', 'sm', undefined, 'pill'),
              'hidden lg:inline-flex',
            )}
          >
            Explore products
          </Link>
          <MobileNav tracks={tracks} />
        </div>
      </div>
    </header>
  );
}
