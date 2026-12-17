/**
 * (store)/layout.tsx
 * Wraps every public page in the header and footer.
 *
 * What the parentheses mean
 * -------------------------
 * `(store)` is a ROUTE GROUP. Folders in brackets are organisational only:
 * they do not appear in the URL, so (store)/shop/page.tsx still serves
 * /shop, not /store/shop.
 *
 * The point is to give a set of pages a shared layout without giving them
 * a shared URL prefix. The public store gets this header and footer; the
 * admin panel and the signed-in library will get their own layouts in
 * their own groups, and /api routes are untouched.
 *
 * Doing it with a component imported into each page would work until
 * someone adds a page and forgets. Here the file's position in the folder
 * tree is what applies it, so forgetting is not available.
 *
 * A layout also does NOT re-render when you navigate between the pages
 * inside it. Moving from the shop to a workbook leaves the header alone,
 * so the sticky bar does not flicker and the theme toggle keeps its state.
 */
import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { CookieConsent } from '@/features/legal/cookie-consent';

// The shared header reads the live catalogue, so public routes must render at
// request time rather than trying to query the database during a build.
export const dynamic = 'force-dynamic';

export default function StoreLayout({ children }: { children: ReactNode }) {
  return (
    /*
     * min-h-dvh with a column flex and `mt-auto` on the footer keeps the
     * footer at the bottom of a short page instead of floating halfway
     * up. dvh rather than vh because on mobile browsers vh ignores the
     * address bar, leaving a gap that appears and disappears as you
     * scroll.
     */
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      {/* The skip link's target. tabIndex={-1} lets it receive focus
          programmatically, so the next Tab continues from here - which is
          the whole point of skipping. */}
      <div id="main" tabIndex={-1} className="flex flex-1 flex-col">
        {children}
      </div>
      <SiteFooter />
      <CookieConsent />
    </div>
  );
}
