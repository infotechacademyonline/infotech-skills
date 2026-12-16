/** The canonical customer dashboard route. */
import { ArrowRight, BookOpen, ShoppingBag, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Stat } from '@/components/ui/stat';
import { AccountNav } from '@/features/auth/components/account-nav';
import { requireUser } from '@/features/auth/server/session';
import { entitlements } from '@/features/entitlements/server';
import { orders } from '@/features/orders/server';

export const metadata: Metadata = {
  title: 'Dashboard',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await requireUser('/dashboard');
  if (user.role !== 'customer') redirect('/admin/dashboard');
  const [owned, recentOrders] = await Promise.all([
    entitlements().listForUser(user.id),
    orders().listForUserWithItems(user.id, 5),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <section className="bg-gradient-brand relative overflow-hidden rounded-[1.75rem] p-6 shadow-lg sm:p-8">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-on-navy-muted text-xs font-semibold tracking-[0.2em] uppercase">
              Customer dashboard
            </p>
            <h1 className="font-display text-on-navy mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Welcome back, {user.name?.split(' ')[0] || 'there'}.
            </h1>
            <p className="text-on-navy-muted mt-2 max-w-xl text-sm">
              Pick up where you left off, explore the catalogue, or manage your
              profile and account details.
            </p>
          </div>
          <Link
            href="/profile"
            className="bg-on-navy/15 text-on-navy inline-flex items-center gap-2 self-start rounded-xl px-4 py-2.5 text-sm font-semibold ring-1 ring-white/20 transition hover:bg-white/20 sm:self-auto"
          >
            <UserRound className="size-4" />
            View profile
          </Link>
        </div>
        <div
          aria-hidden
          className="absolute -right-12 -bottom-24 size-64 rounded-full bg-white/10 blur-2xl"
        />
      </section>

      <AccountNav />

      <section aria-labelledby="overview">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
              Overview
            </p>
            <h2 id="overview" className="text-fg mt-1 text-2xl font-bold">
              Your learning shelf
            </h2>
          </div>
          <Link href="/shop" className="text-accent text-sm font-semibold">
            Browse catalogue <ArrowRight className="ml-1 inline size-4" />
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="In your library" value={String(owned.length)} />
          <Stat label="Recent orders" value={String(recentOrders.length)} />
          <Stat label="Account status" value="Active" />
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-2" aria-label="Quick actions">
        <Card className="p-6">
          <BookOpen className="text-accent size-5" />
          <h2 className="text-fg mt-4 text-lg font-semibold">
            Continue learning
          </h2>
          <p className="text-fg-muted mt-1 text-sm">
            Open your library to read or download products you already own.
          </p>
          <Link
            href="/profile/library"
            className="text-accent mt-4 inline-flex text-sm font-semibold"
          >
            Open library <ArrowRight className="ml-1 size-4" />
          </Link>
        </Card>
        <Card className="p-6">
          <ShoppingBag className="text-accent size-5" />
          <h2 className="text-fg mt-4 text-lg font-semibold">
            Find your next resource
          </h2>
          <p className="text-fg-muted mt-1 text-sm">
            Explore playbooks, courses, bundles, and practical file packs.
          </p>
          <Link
            href="/shop"
            className="text-accent mt-4 inline-flex text-sm font-semibold"
          >
            Explore the shop <ArrowRight className="ml-1 size-4" />
          </Link>
        </Card>
      </section>
    </main>
  );
}
