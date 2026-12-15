'use client';
import { cn } from 'cn';
import { LogOut, User } from 'lucide-react';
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
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return (
    <div className="flex items-center gap-1">
      <Link
        href="/account"
        aria-label={`Open ${name} profile`}
        className={cn(
          'flex items-center gap-2 rounded-full px-2 py-1.5 text-sm font-medium transition-colors duration-200',
          'text-fg-muted hover:bg-bg-sunken hover:text-fg',
        )}
      >
        <span className="bg-accent-subtle text-accent grid size-8 place-items-center rounded-full text-[11px] font-bold">
          {initials || <User className="size-4" />}
        </span>
        <span className="hidden max-w-32 truncate sm:inline">{name}</span>
      </Link>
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
