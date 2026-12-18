import { Check, CreditCard, LockKeyhole } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/features/auth/server/session';
import { BuyerBookCover } from '@/features/buyer/components/buyer-book-card';
import { BuyerPageHeader } from '@/features/buyer/components/buyer-page-header';
import { entitlements } from '@/features/entitlements/server';
import { readMembership } from '@/features/membership/server';

export const metadata: Metadata = {
  title: 'Membership',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function MembershipPage() {
  const user = await requireUser('/profile/membership');
  const owned = await entitlements().listForUser(user.id);
  const membership = readMembership(owned);
  const reading = membership.products[0] ?? null;

  return (
    <main className="bg-bg-sunken min-h-full">
      <BuyerPageHeader
        title="Membership"
        subtitle="Read every product online, and pay less when you want to own one."
        active="membership"
      />
      <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-8 sm:px-6 sm:py-10 lg:grid-cols-[1.45fr_0.75fr]">
        <div className="flex flex-col gap-5">
          <section className="bg-navy-900 text-on-navy relative overflow-hidden rounded-3xl p-6 shadow-lg sm:p-8">
            <div className="relative z-10 flex flex-wrap items-start justify-between gap-6">
              <div>
                <span className="bg-success/15 text-success inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold">
                  <span aria-hidden>●</span>
                  {membership.active ? 'Active' : 'Not active'}
                </span>
                <h2 className="font-display mt-4 text-3xl font-extrabold">
                  {membership.active
                    ? 'Monthly membership'
                    : 'Read all products online'}
                </h2>
                <p className="text-on-navy-muted mt-2 max-w-md text-sm">
                  {membership.active
                    ? 'Your membership entitlements are active. You can keep reading online for as long as access remains active.'
                    : 'Join when you want unlimited online reading and member pricing on products you decide to keep.'}
                </p>
              </div>
              <p className="font-display text-4xl font-extrabold">
                {membership.active ? 'Active' : 'From $15'}
                <span className="text-on-navy-muted ml-2 text-sm font-medium">
                  {membership.active ? '' : '/ month'}
                </span>
              </p>
            </div>
            <div className="mt-7 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-on-navy-muted text-xs">Access</p>
                <p className="mt-1 text-sm font-semibold">
                  {membership.productCount} products
                </p>
              </div>
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-on-navy-muted text-xs">Downloads</p>
                <p className="mt-1 text-sm font-semibold">
                  Buy a copy to download
                </p>
              </div>
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-on-navy-muted text-xs">Billing</p>
                <p className="mt-1 text-sm font-semibold">Secure checkout</p>
              </div>
            </div>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href={membership.active ? '/profile/orders' : '/pricing'}
                className="text-navy-900 inline-flex items-center rounded-xl bg-white px-4 py-3 text-sm font-semibold"
              >
                {membership.active ? 'View payment history' : 'Become a member'}{' '}
                <CreditCard className="ml-2 size-4" aria-hidden />
              </Link>
              {membership.active && (
                <span className="text-on-navy-muted inline-flex items-center rounded-xl border border-white/20 px-4 py-3 text-sm">
                  Manage billing through support
                </span>
              )}
            </div>
          </section>

          <section className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm sm:p-7">
            <h2 className="font-display text-2xl font-bold">What's included</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {[
                ['Read every product online', 'On any device'],
                ['Member pricing', 'Save when you buy a copy'],
                ['New products', 'Ready to read as they launch'],
                ['Downloads & answer sheets', 'Come with products you buy'],
              ].map(([title, text]) => (
                <div
                  key={title}
                  className="border-border-default flex items-start gap-3 rounded-2xl border p-4"
                >
                  <span className="bg-success/10 text-success grid size-9 shrink-0 place-items-center rounded-xl">
                    <Check className="size-4" aria-hidden />
                  </span>
                  <div>
                    <p className="text-fg text-sm font-semibold">{title}</p>
                    <p className="text-fg-muted mt-1 text-sm">{text}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
        <aside className="flex flex-col gap-5">
          <section className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm">
            <h2 className="font-display text-xl font-bold">Reading now</h2>
            {reading ? (
              <div className="mt-5 flex items-center gap-4">
                <BuyerBookCover
                  slug={reading.slug}
                  title={reading.title}
                  className="size-14 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-fg truncate text-sm font-semibold">
                    {reading.title}
                  </p>
                  <div className="bg-bg-sunken mt-3 h-2 rounded-full">
                    <div className="bg-accent h-2 w-1/3 rounded-full" />
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-fg-muted mt-3 text-sm">
                Start reading a product from your library.
              </p>
            )}
            {reading && (
              <Link
                href={`/reader/${reading.slug}`}
                className="bg-navy-900 text-on-navy mt-5 inline-flex w-full justify-center rounded-xl px-4 py-3 text-sm font-semibold"
              >
                Keep reading
              </Link>
            )}
          </section>
          <section className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm">
            <h2 className="font-display text-xl font-bold">
              Membership access
            </h2>
            <p className="text-fg-muted mt-2 text-sm">
              {membership.active
                ? 'Your online reading access is active. Products you buy stay yours permanently.'
                : 'There is no active membership on this account yet.'}
            </p>
            {membership.active ? (
              <p className="text-fg-muted mt-4 flex items-center gap-2 text-sm">
                <LockKeyhole className="size-4" aria-hidden /> Download access
                is separate and shown in your library.
              </p>
            ) : (
              <Link
                href="/pricing"
                className="bg-accent text-fg-on-accent mt-5 inline-flex rounded-xl px-4 py-3 text-sm font-semibold"
              >
                See pricing
              </Link>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
