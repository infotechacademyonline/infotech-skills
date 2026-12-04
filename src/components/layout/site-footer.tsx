/**
 * site-footer.tsx
 * The foot of every public page.
 * Called by: src/app/(store)/layout.tsx
 *
 * Deliberately sparse. Blueprint section 19 requires a physical business
 * address and an unsubscribe link in marketing email, and real legal pages
 * before launch — none of which exist yet. Linking to a Terms page that
 * returns 404 is worse than not linking to it, and inventing the text of
 * a refund policy would be inventing a promise the business has to keep.
 *
 * So: what is true today, and a TODO for what must land before launch.
 *
 * TODO(abdulmatin, before launch): terms, privacy, refund policy, contact
 * address, VAT/registration details.
 */
import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="border-border-default bg-bg-sunken mt-auto border-t">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="flex max-w-sm flex-col gap-2">
          <p className="text-fg text-sm font-bold">
            Infotech<span className="text-accent">Skills</span>
          </p>
          <p className="text-fg-muted text-sm">
            Hands-on IT workbooks that get you job-ready. From Infotech Academy.
          </p>
        </div>

        <nav aria-label="Footer" className="flex flex-col gap-2">
          <h2 className="text-fg-subtle text-xs font-semibold tracking-wide uppercase">
            Browse
          </h2>
          <Link
            href="/shop"
            className="text-fg-muted hover:text-fg text-sm underline-offset-4 hover:underline"
          >
            All workbooks
          </Link>
          <Link
            href="/shop?sort=newest"
            className="text-fg-muted hover:text-fg text-sm underline-offset-4 hover:underline"
          >
            Newest
          </Link>
        </nav>
      </div>

      <div className="border-border-default border-t">
        <p className="text-fg-subtle mx-auto w-full max-w-6xl px-4 py-5 text-xs sm:px-6">
          {/*
            A fixed year, not new Date().getFullYear(). A date computed
            during render differs between the server and the browser when
            they straddle midnight or sit in different time zones, which
            React reports as a hydration mismatch. It also quietly makes
            every page uncacheable-looking. One number, changed once a year.
          */}
          © 2026 Infotech Academy. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
