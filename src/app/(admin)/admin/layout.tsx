/**
 * (admin)/admin/layout.tsx
 * The chrome around every staff page: a nav, and a bar that makes it
 * impossible to forget which side of the store you are looking at.
 *
 * This layout is NOT the security boundary, and the distinction matters
 * enough to write down. Next's own guide says a layout "does not control
 * whether the rest of the route renders" - the router renders the page
 * regardless, and its data can reach the RSC payload - and layouts do not
 * re-render on client-side navigation. So every page under here calls
 * `requireStaff()` for itself. The call below is only so the nav can show
 * who is signed in.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { requireStaff } from '@/features/admin/server/guard';

export const metadata: Metadata = {
  title: { default: 'Staff', template: '%s · Staff · Infotech Skills' },
  /* Never indexed, and never followed. A staff area in a search index is
     a map of the store's soft underbelly drawn for strangers. */
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = 'force-dynamic';

const LINKS = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/members', label: 'Members' },
  { href: '/admin/products', label: 'Products' },
  { href: '/admin/orders', label: 'Orders' },
  { href: '/admin/audit', label: 'Audit log' },
];

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const staff = await requireStaff();

  return (
    <div className="flex min-h-dvh flex-col">
      {/*
        A loud, permanent reminder of where you are. Staff tools that look
        like the customer site are how someone edits live data believing
        they are on staging - and this panel can refund money.
      */}
      <div className="bg-warm-subtle text-warm border-b px-4 py-1.5 text-center text-xs font-medium">
        Staff area — changes here affect real customers and are recorded against{' '}
        {staff.email}
      </div>

      <header className="border-b px-4 py-3 sm:px-6">
        <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-4">
          <span className="text-fg text-sm font-semibold">Infotech Skills</span>

          <ul className="flex list-none items-center gap-3 p-0">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="text-fg-muted hover:text-fg text-sm"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>

          <span className="text-fg-subtle ml-auto text-xs">
            {staff.email} · {staff.role}
          </span>

          <Link href="/" className="text-fg-muted hover:text-fg text-xs">
            Back to the store
          </Link>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}
