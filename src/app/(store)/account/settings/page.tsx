import { Bell, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '@/components/ui/card';
import { AccountDataControls } from '@/features/auth/components/account-data-controls';
import { AccountNav } from '@/features/auth/components/account-nav';
import { requireUser } from '@/features/auth/server/session';
export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';
export default async function SettingsPage() {
  const user = await requireUser('/profile/settings');
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6 sm:py-14">
      <div>
        <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
          Account
        </p>
        <h1 className="text-fg mt-2 text-3xl font-bold tracking-tight">
          Settings
        </h1>
        <p className="text-fg-muted mt-2 text-sm">
          Manage sign-in, notifications, and account security.
        </p>
      </div>
      <AccountNav
        dashboardHref={
          user.role === 'customer' ? '/dashboard' : '/admin/dashboard'
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <KeyRound className="text-accent size-5" />
          <h2 className="text-fg mt-4 font-semibold">Password</h2>
          <p className="text-fg-muted mt-1 text-sm">
            Change your password or recover access securely.
          </p>
          <Link
            href="/forgot-password"
            className="text-accent mt-4 inline-flex text-sm font-semibold"
          >
            Manage password →
          </Link>
        </Card>
        <Card className="p-5">
          <Mail className="text-accent size-5" />
          <h2 className="text-fg mt-4 font-semibold">Email address</h2>
          <p className="text-fg-muted mt-1 text-sm">
            Signed in as {user.email}.
          </p>
          <p className="text-fg-subtle mt-4 text-xs">
            Email changes are handled through a verified support request.
          </p>
        </Card>
        <Card className="p-5">
          <Bell className="text-accent size-5" />
          <h2 className="text-fg mt-4 font-semibold">Notifications</h2>
          <p className="text-fg-muted mt-1 text-sm">
            Purchase receipts and access emails are always sent to your account
            email.
          </p>
        </Card>
        <Card className="p-5">
          <ShieldCheck className="text-accent size-5" />
          <h2 className="text-fg mt-4 font-semibold">Sessions</h2>
          <p className="text-fg-muted mt-1 text-sm">
            Review and end devices signed in to your account.
          </p>
          <Link
            href="/profile"
            className="text-accent mt-4 inline-flex text-sm font-semibold"
          >
            View sessions →
          </Link>
        </Card>
      </div>
      <AccountDataControls />
    </main>
  );
}
