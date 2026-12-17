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

import {
  ArrowUpRight,
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  Package,
  ScrollText,
  Settings2,
  ShieldCheck,
  Users,
} from 'lucide-react';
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
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/products', label: 'Products', icon: Package },
  { href: '/admin/orders', label: 'Orders', icon: ClipboardList },
  { href: '/admin/users', label: 'Users', icon: Users },
  { href: '/admin/reviews', label: 'Reviews', icon: ClipboardList },
  { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
];

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const staff = await requireStaff();

  return (
    <div className="bg-bg-sunken min-h-dvh lg:flex">
      <aside className="bg-navy-900 text-on-navy flex w-full shrink-0 flex-col lg:sticky lg:top-0 lg:h-dvh lg:w-64">
        <div className="border-on-navy/10 flex items-center gap-3 border-b px-6 py-5">
          <span className="bg-accent text-fg-on-accent grid size-9 place-items-center rounded-xl text-sm font-black">
            IS
          </span>
          <div>
            <p className="text-sm font-semibold tracking-tight">
              Infotech Skills
            </p>
            <p className="text-on-navy-muted mt-0.5 text-[11px] tracking-[0.18em] uppercase">
              Admin workspace
            </p>
          </div>
        </div>

        <nav className="flex-1 px-4 py-6" aria-label="Admin navigation">
          <p className="text-on-navy-subtle px-3 text-[10px] font-semibold tracking-[0.2em] uppercase">
            Workspace
          </p>
          <ul className="mt-3 flex list-none flex-col gap-1 p-0">
            {LINKS.map((link) => {
              const Icon = link.icon;
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-on-navy-muted hover:bg-on-navy/10 hover:text-on-navy flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors"
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span>{link.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="text-on-navy-subtle mt-8 px-3 text-[10px] font-semibold tracking-[0.2em] uppercase">
            Coming soon
          </p>
          <ul className="mt-3 flex list-none flex-col gap-1 p-0">
            <li>
              <span className="text-on-navy-subtle flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm">
                <BarChart3 className="size-4" /> Analytics
              </span>
            </li>
            <li>
              <span className="text-on-navy-subtle flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm">
                <Settings2 className="size-4" /> Settings
              </span>
            </li>
          </ul>
        </nav>

        <div className="border-on-navy/10 border-t p-4">
          <div className="bg-on-navy/10 flex items-center gap-3 rounded-xl p-3">
            <span className="bg-accent/20 text-accent grid size-8 place-items-center rounded-full text-xs font-bold">
              {staff.name?.slice(0, 1) ?? 'A'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">
                {staff.name || 'Admin'}
              </p>
              <p className="text-on-navy-subtle truncate text-[11px]">
                {staff.email}
              </p>
            </div>
            <ShieldCheck
              className="text-accent size-4"
              aria-label={`${staff.role} role`}
            />
          </div>
          <Link
            href="/"
            className="text-on-navy-muted hover:text-on-navy mt-3 flex items-center gap-2 px-2 text-xs transition-colors"
          >
            <ArrowUpRight className="size-3.5" /> View storefront
          </Link>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <div className="bg-warm-subtle text-warm border-b px-6 py-2 text-xs font-medium">
          Staff area · changes are recorded against {staff.email}
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-8 sm:px-8 lg:px-10">
          {children}
        </main>
      </div>
    </div>
  );
}
