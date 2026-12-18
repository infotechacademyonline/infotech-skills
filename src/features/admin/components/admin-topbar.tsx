'use client';

/**
 * admin-topbar.tsx
 * Breadcrumb, search, and the reminder of whose name is on every change.
 * Called by: (admin)/admin/layout.tsx.
 *
 * Client-side for the same reason as the sidebar - the breadcrumb is
 * derived from the path, and a server layout would freeze it at whatever
 * page loaded first - plus the Ctrl-K shortcut, which needs a listener.
 */
import { Bell, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * Where each page sits, for the breadcrumb.
 *
 * A table rather than something clever with the URL. "/admin/audit"
 * should read "Admin / Security / Audit log", and no amount of splitting
 * on slashes produces "Security" or turns "audit" into "Audit log". The
 * grouping is editorial, so it is written down.
 */
const TRAIL: Record<string, string[]> = {
  '/admin/dashboard': ['Dashboard'],
  '/admin/products': ['Commerce', 'Products'],
  '/admin/orders': ['Commerce', 'Orders'],
  '/admin/users': ['People', 'Users'],
  '/admin/members': ['People', 'Members'],
  '/admin/reviews': ['People', 'Reviews'],
  '/admin/audit': ['Security', 'Audit log'],
  '/admin/search': ['Search'],
};

function trailFor(pathname: string): string[] {
  if (TRAIL[pathname]) return TRAIL[pathname] as string[];

  /*
   * A nested page, such as /admin/products/sql-performance. Fall back to
   * its section, so a deep page never shows a bare "Admin".
   */
  const match = Object.keys(TRAIL).find(
    (key) => key !== '/admin/dashboard' && pathname.startsWith(`${key}/`),
  );

  return match ? (TRAIL[match] as string[]) : [];
}

export function AdminTopbar({
  staffEmail,
  hasAlerts,
}: {
  staffEmail: string;
  /** Whether anything is actually waiting. Drives the dot on the bell. */
  hasAlerts: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const trail = trailFor(pathname);

  /* Ctrl-K / Cmd-K focuses the box, as the chip in it promises. */
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="flex flex-wrap items-center gap-3 px-1 py-4 sm:gap-4">
      {/*
        Hidden on a phone. There is no room for it beside the bell and
        the pill, and the page title below already says where you are -
        a trail cut to "Adm" tells nobody anything.
      */}
      <nav
        aria-label="Breadcrumb"
        className="order-first hidden min-w-0 flex-1 sm:block"
      >
        {/*
          One line that scrolls, never three that wrap. Wrapped, the
          trail pushed the pill beside it out of shape and the header
          grew taller than the page title it sits above.
        */}
        <ol className="text-fg-subtle flex scrollbar-none list-none items-center gap-1.5 overflow-x-auto p-0 text-sm whitespace-nowrap">
          <li>
            <Link href="/admin/dashboard" className="hover:text-fg">
              Admin
            </Link>
          </li>
          {trail.map((part, index) => (
            <li key={part} className="flex items-center gap-1.5">
              <span aria-hidden="true">/</span>
              <span
                className={
                  index === trail.length - 1 ? 'text-fg font-medium' : undefined
                }
              >
                {part}
              </span>
            </li>
          ))}
        </ol>
      </nav>

      {/* <search> is the element for this; role="search" on a form is the
          older way of saying the same thing less precisely. */}
      <search className="order-last w-full sm:order-none sm:w-72">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = input.current?.value.trim() ?? '';
            /* An empty search would just dump every record on the page. */
            if (value)
              router.push(`/admin/search?q=${encodeURIComponent(value)}`);
          }}
        >
          <label className="sr-only" htmlFor="admin-search">
            Search orders, products and people
          </label>
          <div className="border-border-default bg-bg-raised focus-within:border-accent flex items-center gap-2 rounded-xl border px-3 py-2 transition-colors">
            <Search
              className="text-fg-subtle size-4 shrink-0"
              aria-hidden="true"
            />
            <input
              id="admin-search"
              ref={input}
              name="q"
              defaultValue={params.get('q') ?? ''}
              placeholder="Search orders, products, people"
              className="text-fg placeholder:text-fg-subtle min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
            <kbd className="bg-bg-sunken text-fg-subtle hidden rounded px-1.5 py-0.5 font-mono text-[10px] sm:block">
              Ctrl K
            </kbd>
          </div>
        </form>
      </search>

      <Link
        href="/admin/dashboard#attention"
        className="border-border-default bg-bg-raised hover:border-accent relative order-1 grid size-10 shrink-0 place-items-center rounded-xl border transition-colors sm:order-none"
        aria-label={
          hasAlerts ? 'Jump to what needs attention' : 'Nothing needs attention'
        }
      >
        <Bell className="text-fg-muted size-4" aria-hidden="true" />
        {/*
          The dot appears only when something is genuinely waiting. A
          permanent dot is a permanent false alarm.
        */}
        {hasAlerts ? (
          <span
            className="bg-danger ring-bg-raised absolute top-2 right-2 size-2 rounded-full ring-2"
            aria-hidden="true"
          />
        ) : null}
      </Link>

      {/*
        Whose name goes on every change made from here. Deliberately a
        warm, slightly loud pill: on a shared machine it is the only thing
        standing between "I fixed a price" and "somebody fixed a price".
      */}
      <p className="border-warning/40 bg-warning/10 text-fg order-2 flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs sm:order-none">
        <span
          className="bg-warning size-2 shrink-0 rounded-full"
          aria-hidden="true"
        />
        <span className="truncate">Recording as {staffEmail}</span>
      </p>
    </header>
  );
}
