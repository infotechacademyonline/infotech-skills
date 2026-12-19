'use client';

import { cn } from 'cn';
/**
 * admin-sidebar.tsx
 * The dark rail down the left of every staff page.
 * Called by: (admin)/admin/layout.tsx.
 *
 * A client component for ONE reason: the active link. Which entry is
 * highlighted depends on the current path, and a server layout does not
 * re-render on client-side navigation, so a server-rendered highlight
 * would stick to whichever page was loaded first and quietly lie from
 * then on. usePathname is the fix, and it needs the client.
 *
 * Everything else here - the counts, who is signed in - is passed down
 * as props, already read on the server. None of it is fetched here.
 */
import {
  ArrowUpRight,
  BarChart3,
  BookText,
  LayoutDashboard,
  Menu,
  Receipt,
  ScrollText,
  Settings,
  Star,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useState } from 'react';

export interface SidebarCounts {
  productsNeedingFile: number;
  ordersNeedingLook: number;
  reviewsWaiting: number;
}

interface Entry {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** Which count to show, if any. */
  badge?: keyof SidebarCounts;
  /** Amber rather than grey: this one is costing money. */
  urgent?: boolean;
}

const GROUPS: { heading: string; entries: Entry[] }[] = [
  {
    heading: 'Overview',
    entries: [
      { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ],
  },
  {
    heading: 'Commerce',
    entries: [
      {
        href: '/admin/products',
        label: 'Products',
        icon: BookText,
        badge: 'productsNeedingFile',
        urgent: true,
      },
      {
        href: '/admin/orders',
        label: 'Orders',
        icon: Receipt,
        badge: 'ordersNeedingLook',
      },
    ],
  },
  {
    heading: 'People',
    entries: [
      { href: '/admin/users', label: 'Users', icon: Users },
      {
        href: '/admin/reviews',
        label: 'Reviews',
        icon: Star,
        badge: 'reviewsWaiting',
      },
      { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
    ],
  },
  {
    heading: 'More',
    entries: [{ href: '/admin/settings', label: 'Settings', icon: Settings }],
  },
];

/*
 * Named here rather than left out, because "not built yet" and "I cannot
 * find it" look identical to somebody hunting for Settings. A greyed row
 * saying Soon answers the question before it is asked.
 */
const SOON = [{ label: 'Analytics', icon: BarChart3 }];

export function AdminSidebar({
  staff,
  counts,
  storeIsLive,
}: {
  staff: { name: string | null; email: string; role: string };
  counts: SidebarCounts;
  storeIsLive: boolean;
}) {
  const pathname = usePathname();
  const panelId = useId();
  const [open, setOpen] = useState(false);

  /*
   * Close on navigation. Next keeps this component mounted across a
   * client-side route change, so without this the drawer stays open
   * over the page it just opened and has to be dismissed by hand.
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: closing is the point of watching the path
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <>
      {/*
        The phone header. Below lg the rail itself is hidden, because a
        full-height navy column pushed the actual page a screen and a
        half down and overflowed sideways into the bargain.
      */}
      <header className="bg-navy-900 text-on-navy sticky top-0 z-40 flex items-center gap-3 px-4 py-3 lg:hidden">
        <span className="bg-accent text-fg-on-accent grid size-9 shrink-0 place-items-center rounded-xl text-xs font-black">
          IS
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">
            Infotech Skills
          </span>
          <span className="text-on-navy-muted flex items-center gap-1.5 text-xs">
            <span
              className={cn(
                'size-1.5 rounded-full',
                storeIsLive ? 'bg-success' : 'bg-warning',
              )}
              aria-hidden="true"
            />
            {storeIsLive ? 'Store is live' : 'Store is not live'}
          </span>
        </span>

        <button
          type="button"
          onClick={() => setOpen((was) => !was)}
          aria-expanded={open}
          aria-controls={panelId}
          className="bg-on-navy/10 hover:bg-on-navy/20 grid size-10 shrink-0 place-items-center rounded-xl transition-colors"
        >
          {open ? (
            <X className="size-5" aria-hidden="true" />
          ) : (
            <Menu className="size-5" aria-hidden="true" />
          )}
          <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
        </button>
      </header>

      <aside
        id={panelId}
        className={cn(
          'lg:sticky lg:top-0 lg:block lg:h-dvh lg:w-[272px] lg:shrink-0 lg:p-3',
          open ? 'block px-3 pb-3' : 'hidden',
        )}
      >
        <div className="bg-navy-900 text-on-navy flex h-full flex-col rounded-3xl px-4 py-5">
          {/* Who and where. Repeated in the phone header above, so it is
            the rail's own copy that stands down on small screens. */}
          <div className="hidden items-center gap-3 px-2 lg:flex">
            <span className="bg-accent text-fg-on-accent grid size-10 place-items-center rounded-xl text-sm font-black">
              IS
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight">
                Infotech Skills
              </p>
              <p className="text-on-navy-muted text-xs">Admin workspace</p>
            </div>
          </div>

          {/*
          Which store this is. The single most useful line on the page
          when somebody has a staging tab and a production tab open and
          is about to refund an order in one of them.
        */}
          <Link
            href="/"
            className="bg-on-navy/10 hover:bg-on-navy/15 mt-4 hidden items-center justify-between gap-2 rounded-xl px-3 py-2.5 transition-colors lg:flex"
          >
            <span className="sr-only">View the storefront</span>
            <span className="flex items-center gap-2 text-xs font-medium">
              <span
                className={cn(
                  'size-2 rounded-full',
                  storeIsLive ? 'bg-success' : 'bg-warning',
                )}
                aria-hidden="true"
              />
              {storeIsLive ? 'Store is live' : 'Store is not live'}
            </span>
            <span className="text-on-navy-subtle text-xs">
              {storeIsLive ? 'Production' : 'Development'}
            </span>
          </Link>

          <nav
            className="flex-1 scrollbar-none overflow-y-auto lg:mt-5"
            aria-label="Admin"
          >
            {GROUPS.map((group) => (
              <div key={group.heading} className="mb-5">
                <p className="text-on-navy-subtle px-3 text-[10px] font-semibold tracking-[0.2em] uppercase">
                  {group.heading}
                </p>

                <ul className="mt-2 flex list-none flex-col gap-1 p-0">
                  {group.entries.map((entry) => {
                    const Icon = entry.icon;
                    const active = pathname === entry.href;
                    const count = entry.badge ? counts[entry.badge] : 0;

                    return (
                      <li key={entry.href}>
                        <Link
                          href={entry.href}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors',
                            active
                              ? 'bg-bg text-fg font-semibold shadow-sm'
                              : 'text-on-navy-muted hover:bg-on-navy/10 hover:text-on-navy',
                          )}
                        >
                          <Icon
                            className="size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="flex-1">{entry.label}</span>

                          {/*
                          Only when there is something there. A badge
                          reading 0 is a permanent "nothing to do", and
                          after a week nobody reads any of them.
                        */}
                          {count > 0 ? (
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[10px] font-bold',
                                entry.urgent
                                  ? 'bg-danger/20 text-danger'
                                  : 'bg-warning/20 text-warning',
                              )}
                            >
                              {count}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <p className="text-on-navy-subtle px-3 text-[10px] font-semibold tracking-[0.2em] uppercase">
              Coming soon
            </p>
            <ul className="mt-2 flex list-none flex-col gap-1 p-0">
              {SOON.map((item) => {
                const Icon = item.icon;

                return (
                  <li key={item.label}>
                    <span className="text-on-navy-subtle flex items-center gap-3 rounded-xl px-3 py-2 text-sm">
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1">{item.label}</span>
                      <span className="bg-on-navy/10 rounded-full px-2 py-0.5 text-[10px]">
                        Soon
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="mt-4">
            <Link
              href="/admin/profile"
              className="bg-on-navy/10 hover:bg-on-navy/15 flex items-center gap-3 rounded-2xl p-3 transition-colors"
            >
              <span className="bg-accent text-fg-on-accent grid size-10 shrink-0 place-items-center rounded-full text-xs font-bold">
                {initials(staff.name, staff.email)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {staff.name || 'Staff'}
                </span>
                <span className="text-on-navy-subtle block truncate text-xs capitalize">
                  {staff.role}
                </span>
              </span>
              <span
                className="bg-on-navy/10 grid size-8 shrink-0 place-items-center rounded-xl"
                aria-hidden="true"
              >
                <ArrowUpRight className="size-4" />
              </span>
              <span className="sr-only">Open your profile</span>
            </Link>
          </div>
        </div>
      </aside>
    </>
  );
}

function initials(name: string | null, email: string): string {
  const source = (name ?? '').trim();

  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    return (
      (parts[0]?.[0] ?? '') +
      (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
    ).toUpperCase();
  }

  return (email.slice(0, 2) || '?').toUpperCase();
}
