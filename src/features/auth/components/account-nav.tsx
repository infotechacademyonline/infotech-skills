import { LayoutDashboard, Library, Receipt, Settings } from 'lucide-react';
import Link from 'next/link';

export function AccountNav({
  dashboardHref = '/dashboard',
}: {
  dashboardHref?: string;
} = {}) {
  const links = [
    { href: dashboardHref, label: 'Dashboard', icon: LayoutDashboard },
    { href: '/profile/settings', label: 'Settings', icon: Settings },
    { href: '/profile/library', label: 'Library', icon: Library },
    { href: '/profile/orders', label: 'Orders', icon: Receipt },
  ];
  return (
    <nav
      aria-label="Account pages"
      className="bg-bg-raised border-border-default flex gap-1 overflow-x-auto rounded-2xl border p-1.5 shadow-sm"
    >
      {links.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className="text-fg-muted hover:bg-bg-sunken hover:text-fg inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors"
        >
          <Icon className="text-accent size-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
