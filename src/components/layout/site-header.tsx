/**
 * site-header.tsx
 * The bar at the top of every public page.
 * Called by: src/app/(store)/layout.tsx
 *
 * Still a server component. It awaits the tracks for the nav, and hands
 * them to two children that are not: the mobile drawer and the theme
 * toggle. That split is the point of the App Router - the interactive
 * parts ship JavaScript, the rest does not.
 *
 * The skip link is the first focusable element on the page. It is
 * invisible until focused, and it is not decoration: without it a
 * keyboard user tabs through the whole header, and on the shop a dozen
 * filter links, before reaching what they came for - on every page, every
 * time. WCAG 2.2 calls this Bypass Blocks (2.4.1).
 */

import { cn } from 'cn';
import { ShoppingCart } from 'lucide-react';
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
        'bg-bg/80 backdrop-blur-xl',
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
          <Logo />
        </Link>

        <nav
          aria-label="Main"
          className="ml-4 hidden items-center gap-1 lg:flex"
        >
          <Link
            href="/shop"
            className="text-fg-muted hover:bg-bg-sunken hover:text-fg rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200"
          >
            Marketplace
          </Link>
          {/* Tracks are a flat list of links rather than a dropdown: six
              items do not need a menu, and a menu would need JavaScript,
              a focus trap and a hover intent delay to feel right. */}
          {tracks.slice(0, 3).map((track) => (
            <Link
              key={track.id}
              href={`/shop?track=${track.slug}`}
              className="text-fg-muted hover:bg-bg-sunken hover:text-fg rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-200"
            >
              {track.name}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/cart"
            className="text-fg-muted hover:bg-bg-sunken hover:text-fg flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors"
            aria-label="Open cart"
          >
            <ShoppingCart className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Cart</span>
          </Link>
          {/*
            The only part of the header that knows who you are, and it asks
            the browser rather than the server on purpose — see the comment
            at the top of account-menu.tsx. Keeping that read out of this
            server component is what lets the home page, the shop and all
            nineteen product pages stay cacheable.
          */}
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
