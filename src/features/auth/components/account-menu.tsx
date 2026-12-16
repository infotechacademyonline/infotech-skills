'use client';

import { cn } from 'cn';
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Settings,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { authClient } from '../client';

export function AccountMenu() {
  const { data: session, isPending } = authClient.useSession();
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function signOut() {
    setIsSigningOut(true);
    await authClient.signOut();
    router.refresh();
    setIsSigningOut(false);
  }

  if (isPending) return <div aria-hidden className="h-9 w-20" />;
  if (!session)
    return (
      <Link
        href="/sign-in"
        className={buttonClasses('ghost', 'sm', undefined, 'pill')}
      >
        Sign in
      </Link>
    );

  const name =
    session.user.name?.trim() || session.user.email.split('@')[0] || 'Account';
  const dashboardHref =
    session.user.role === 'customer' ? '/dashboard' : '/admin/dashboard';
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <div className="flex items-center gap-1">
      <details className="group relative">
        <summary
          className={cn(
            'flex cursor-pointer list-none items-center gap-2 rounded-full px-2 py-1.5 text-sm font-medium transition-colors [&::-webkit-details-marker]:hidden',
            'text-fg-muted hover:bg-bg-sunken hover:text-fg',
          )}
          aria-label="Open account menu"
        >
          <span className="bg-accent-subtle text-accent grid size-8 place-items-center rounded-full text-[11px] font-bold">
            {initials || <User className="size-4" />}
          </span>
          <span className="hidden max-w-32 truncate sm:inline">{name}</span>
          <ChevronDown
            className="hidden size-3.5 transition-transform group-open:rotate-180 sm:block"
            aria-hidden="true"
          />
        </summary>
        <div className="border-border-default bg-bg-raised absolute top-[calc(100%+0.6rem)] right-0 z-50 w-64 rounded-2xl border p-2 shadow-xl">
          <div className="border-border-default mb-2 border-b px-3 pb-3">
            <p className="text-fg truncate text-sm font-semibold">{name}</p>
            <p className="text-fg-muted mt-0.5 truncate text-xs">
              {session.user.email}
            </p>
          </div>
          <nav aria-label="Account" className="flex flex-col gap-1">
            <Link
              href={dashboardHref}
              className="text-fg-muted hover:bg-bg-sunken hover:text-fg flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm"
            >
              <LayoutDashboard className="text-accent size-4" /> Dashboard
            </Link>
            <Link
              href="/profile"
              className="text-fg-muted hover:bg-bg-sunken hover:text-fg flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm"
            >
              <User className="text-accent size-4" /> Profile
            </Link>
            <Link
              href="/profile/settings"
              className="text-fg-muted hover:bg-bg-sunken hover:text-fg flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm"
            >
              <Settings className="text-accent size-4" /> Settings
            </Link>
          </nav>
        </div>
      </details>
      <button
        type="button"
        onClick={signOut}
        disabled={isSigningOut}
        className="text-fg-muted hover:bg-bg-sunken hover:text-fg rounded-full p-2 transition-colors duration-200 disabled:opacity-50"
        aria-label="Sign out"
      >
        <LogOut aria-hidden className="size-4" />
      </button>
    </div>
  );
}
