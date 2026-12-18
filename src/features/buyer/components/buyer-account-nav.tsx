import { cn } from 'cn';
import Link from 'next/link';

export type BuyerAccountTab =
  | 'library'
  | 'orders'
  | 'reviews'
  | 'membership'
  | 'settings';

const tabs = [
  { key: 'library', href: '/dashboard', label: 'My Library' },
  { key: 'orders', href: '/profile/orders', label: 'Orders & receipts' },
  { key: 'reviews', href: '/profile/reviews', label: 'My reviews' },
  { key: 'membership', href: '/profile/membership', label: 'Membership' },
  { key: 'settings', href: '/profile', label: 'Settings' },
] as const satisfies ReadonlyArray<{
  key: BuyerAccountTab;
  href: string;
  label: string;
}>;

/** The buyer navigation used by every account page in the supplied design. */
export function BuyerAccountNav({ active }: { active: BuyerAccountTab }) {
  return (
    <nav
      aria-label="Buyer account"
      className="relative z-10 mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === active ? 'page' : undefined}
          className={cn(
            'min-h-12 shrink-0 rounded-t-2xl px-4 py-3 text-sm font-semibold transition-colors sm:px-5',
            tab.key === active
              ? 'bg-bg-sunken text-fg'
              : 'text-on-navy-muted hover:text-on-navy hover:bg-white/10',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
