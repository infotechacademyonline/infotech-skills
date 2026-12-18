import { KeyRound, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { AccountDataControls } from '@/features/auth/components/account-data-controls';
import { SessionList } from '@/features/auth/components/session-list';
import { requireUser } from '@/features/auth/server/session';
import { sessions } from '@/features/auth/server/sessions';
import { BuyerPageHeader } from './buyer-page-header';
import { BuyerProfileForm } from './buyer-profile-form';

export async function BuyerProfilePage() {
  const user = await requireUser('/profile');
  const activeSessions = await sessions().listForUser(user.id);
  const initials = (user.name ?? user.email).slice(0, 2).toUpperCase();

  return (
    <main className="bg-bg-sunken min-h-full">
      <BuyerPageHeader
        title="Settings"
        subtitle="Your details, how you sign in, and which emails you get."
        active="settings"
      />
      <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-8 sm:px-6 sm:py-10 lg:grid-cols-[1.45fr_0.75fr]">
        <div className="flex flex-col gap-5">
          <BuyerProfileForm initialName={user.name ?? ''} email={user.email} />
          <section className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm sm:p-7">
            <h2 className="font-display text-2xl font-bold">
              Sign-in & security
            </h2>
            <div className="mt-5 space-y-3">
              <div className="border-border-default flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
                <div className="flex items-center gap-3">
                  <span className="bg-bg-sunken grid size-10 place-items-center rounded-xl">
                    <KeyRound className="size-4" aria-hidden />
                  </span>
                  <div>
                    <p className="text-fg text-sm font-semibold">Password</p>
                    <p className="text-fg-muted text-sm">
                      Use one you do not use anywhere else.
                    </p>
                  </div>
                </div>
                <Link
                  href="/forgot-password"
                  className="border-border-default rounded-xl border px-3 py-2 text-sm font-semibold"
                >
                  Change password
                </Link>
              </div>
              <div className="border-border-default flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
                <div className="flex items-center gap-3">
                  <span className="bg-bg-sunken grid size-10 place-items-center rounded-xl">
                    <ShieldCheck className="size-4" aria-hidden />
                  </span>
                  <div>
                    <p className="text-fg text-sm font-semibold">
                      Two-step sign-in{' '}
                      <span className="bg-bg-sunken text-fg-muted ml-1 rounded-full px-2 py-0.5 text-xs">
                        Not configured
                      </span>
                    </p>
                    <p className="text-fg-muted text-sm">
                      Add another layer of protection when it is available.
                    </p>
                  </div>
                </div>
              </div>
              <div className="bg-bg-sunken flex items-center gap-3 rounded-2xl p-4">
                <span className="bg-bg-raised text-accent grid size-10 place-items-center rounded-xl text-sm font-bold">
                  {initials}
                </span>
                <div>
                  <p className="text-fg text-sm font-semibold">This device</p>
                  <p className="text-fg-muted text-sm">Signed in now</p>
                </div>
              </div>
            </div>
          </section>
          <section className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm sm:p-7">
            <h2 className="font-display text-2xl font-bold">Emails</h2>
            <div className="divide-border-default mt-5 divide-y">
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-fg text-sm font-semibold">
                    Receipts and account emails
                  </p>
                  <p className="text-fg-muted text-sm">
                    Always sent, so you never miss a download link.
                  </p>
                </div>
                <span className="bg-bg-sunken text-fg-muted rounded-full px-3 py-1 text-xs font-semibold">
                  <LockKeyhole className="mr-1 inline size-3" aria-hidden />{' '}
                  Always on
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-fg text-sm font-semibold">
                    New versions of my products
                  </p>
                  <p className="text-fg-muted text-sm">
                    When something you own gets an update.
                  </p>
                </div>
                <span className="text-accent text-xl" aria-hidden="true">
                  ✓
                </span>
                <span className="sr-only">Enabled</span>
              </div>
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <p className="text-fg text-sm font-semibold">
                    New products and offers
                  </p>
                  <p className="text-fg-muted text-sm">
                    Now and then. Unsubscribe any time.
                  </p>
                </div>
                <span
                  className="border-border-strong size-5 rounded border"
                  aria-hidden="true"
                />
                <span className="sr-only">Disabled</span>
              </div>
            </div>
          </section>
        </div>
        <aside className="flex flex-col gap-5">
          <AccountDataControls />
          <div className="bg-navy-900 text-on-navy rounded-3xl p-6 shadow-lg">
            <Mail className="text-cobalt-300 size-5" aria-hidden />
            <h2 className="font-display mt-4 text-2xl font-bold">
              Need a hand?
            </h2>
            <p className="text-on-navy-muted mt-2 text-sm">
              Questions about a download, a payment or your account? We are
              happy to help.
            </p>
            <a
              href="mailto:support@infotechskills.com"
              className="text-cobalt-300 mt-4 inline-flex text-sm font-semibold"
            >
              Contact support →
            </a>
          </div>
        </aside>
      </div>
      <div className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-6">
        <SessionList sessions={activeSessions} />
      </div>
    </main>
  );
}
