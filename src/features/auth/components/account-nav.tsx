import {
  LayoutDashboard,
  Library,
  Receipt,
  Settings,
  User,
} from 'lucide-react';
import Link from 'next/link';

const LINKS = [
  { href: '/account', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/account/profile', label: 'Profile', icon: User },
  { href: '/account/settings', label: 'Settings', icon: Settings },
  { href: '/account/library', label: 'Library', icon: Library },
  { href: '/account/orders', label: 'Orders', icon: Receipt },
];
export function AccountNav() {
  return (
    <nav
      aria-label="Account pages"
      className="bg-bg-raised border-border-default flex gap-1 overflow-x-auto rounded-2xl border p-1.5 shadow-sm"
    >
      {LINKS.map(({ href, label, icon: Icon }) => (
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
