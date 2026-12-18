/**
 * site-footer.tsx
 * The foot of every public page.
 * Called by: src/app/(store)/layout.tsx
 *
 * Navy in both themes, like the hero, so the page closes the way it
 * opened. That means every colour in here comes from the fixed
 * `on-navy` tokens rather than --isk-fg, which flips to dark ink in light
 * mode and would vanish.
 *
 * Legal links are intentionally visible from every public page. The linked
 * copy is marked as a draft until the business approves the final terms,
 * contacts, tax details, and jurisdiction-specific language.
 */
import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { catalog } from '@/features/catalog/server';

export async function SiteFooter() {
  const tracks = await catalog().getTracks();

  return (
    <footer className="isk-grid-bg bg-navy-900 text-on-navy-muted mt-auto border-t border-white/10">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="flex max-w-sm flex-col gap-4">
          <Logo onNavy />
          <p className="text-on-navy-muted text-sm">
            Practical digital products for learning, building and shipping.
            Built by the team behind Infotech Academy and IRSL Consulting.
          </p>
        </div>

        <nav aria-label="Tracks" className="flex flex-col gap-3">
          <h2 className="isk-eyebrow text-on-navy-subtle">Tracks</h2>
          {tracks.map((track) => (
            <Link
              key={track.id}
              href={`/shop?track=${track.slug}`}
              className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
            >
              {track.name}
            </Link>
          ))}
        </nav>

        <nav aria-label="Browse" className="flex flex-col gap-3">
          <h2 className="isk-eyebrow text-on-navy-subtle">Browse</h2>
          <Link
            href="/shop"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            All products
          </Link>
          <Link
            href="/shop?sort=newest"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Newest
          </Link>
          <Link
            href="/shop?sort=price_asc"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Free &amp; lowest price
          </Link>
          <Link
            href="/pricing"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Pricing
          </Link>
          <Link
            href="/bundles"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Bundles
          </Link>
          <Link
            href="/terms"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Terms
          </Link>
          <Link
            href="/privacy"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Privacy
          </Link>
          <Link
            href="/refunds"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Refunds
          </Link>
          <Link
            href="/cookies"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Cookies
          </Link>
          <Link
            href="/accessibility"
            className="text-on-navy-muted hover:text-on-navy text-sm underline-offset-4 transition-colors hover:underline"
          >
            Accessibility
          </Link>
        </nav>
      </div>

      <div className="border-t border-white/10">
        <p className="text-on-navy-subtle mx-auto w-full max-w-6xl px-4 py-5 text-xs sm:px-6">
          {/*
            A fixed year, not new Date().getFullYear(). A date computed
            during render differs between the server and the browser when
            they straddle midnight or sit in different time zones, which
            React reports as a hydration mismatch. One number, changed
            once a year.
          */}
          © 2026 Infotech Academy. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
