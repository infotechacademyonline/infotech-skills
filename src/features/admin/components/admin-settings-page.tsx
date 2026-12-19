'use client';

/**
 * admin-settings-page.tsx
 * The Settings screen: how the store runs.
 * Called by: src/app/(admin)/admin/settings/page.tsx.
 *
 * A client component, for the two things the design asks for that a
 * server component cannot do: the sub-nav that highlights the section
 * you are looking at, and the bar that appears only once something has
 * actually changed.
 *
 * "Actually changed" is compared against the values the page was given,
 * not a flag set on first keystroke. Typing a character and deleting it
 * again leaves nothing to save, and a bar that insists otherwise
 * teaches people to ignore it.
 *
 * A note on the disabled controls
 * -------------------------------
 * Several rows below are drawn as the design draws them and then
 * disabled, with a line saying why. That is deliberate. The honest
 * alternatives were to leave them out, which loses the design's shape
 * and hides work still to do, or to wire them to a column nothing
 * reads, which would let somebody switch on "work out sales tax" and
 * believe tax was being collected. A visible control that says what it
 * cannot do yet is the only one of the three that cannot mislead.
 */

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useActionState, useEffect, useMemo, useState } from 'react';
import type { AdminFormState } from '../actions';
import type { StoreSettings } from '../server/settings';
import { saveSettingsAction } from '../settings-actions';

const EMPTY: AdminFormState = {};

export interface SettingsStaffRow {
  id: string;
  name: string;
  email: string;
  role: string;
  lastSeenAt: Date | null;
  isYou: boolean;
}

export interface SettingsPageData {
  settings: StoreSettings;
  staff: SettingsStaffRow[];
  /** From the deployment, not editable here. */
  siteUrl: string;
  stripe: { connected: boolean; mode: 'test' | 'live' | 'unknown' };
}

const SECTIONS = [
  { id: 'store', label: 'Store', icon: '⌂' },
  { id: 'payments', label: 'Payments', icon: '▭' },
  { id: 'membership', label: 'Membership', icon: '↻' },
  { id: 'downloads', label: 'Downloads & security', icon: '↓' },
  { id: 'emails', label: 'Emails', icon: '✉' },
  { id: 'team', label: 'Team & roles', icon: '☰' },
  { id: 'legal', label: 'Legal pages', icon: '§' },
];

const CARD = 'bg-bg-raised border-border-default rounded-2xl border p-6';
const FIELD =
  'border-border-default bg-bg-raised text-fg focus:border-accent focus:ring-accent/30 w-full rounded-xl border px-4 py-3 text-sm outline-none focus:ring-2';
const LOCKED = `${FIELD} bg-bg-sunken text-fg-muted`;
const ROW =
  'border-border-default flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4';

/** A short reason, shown where a control would otherwise look broken. */
function NotBuilt({ children }: { children: ReactNode }) {
  return <p className="text-fg-muted mt-2 text-sm">{children}</p>;
}

/*
 * Formatted on the server's fixed locale for the same reason the rest
 * of the admin does it: the server and the browser disagree about the
 * visitor's locale, and React calls that a hydration error.
 */
const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

const ROLE_BLURB = [
  { role: 'Admin', text: 'Everything, including settings, refunds and team.' },
  {
    role: 'Editor',
    text: 'Products, files and reviews. No money or settings.',
  },
  {
    role: 'Support',
    text: 'Orders and customers. Can resend emails and reset downloads.',
  },
];

const BUYER_EMAILS = [
  { label: 'Order receipt', tint: 'bg-success/15' },
  { label: 'Your download is ready', tint: 'bg-accent/15' },
  { label: 'Payment didn’t go through', tint: 'bg-danger/15' },
  { label: 'Membership renewal', tint: 'bg-accent/15' },
  { label: 'New version of a workbook', tint: 'bg-warning/15' },
];

const LEGAL_PAGES = [
  { label: 'Terms of sale', href: '/terms' },
  { label: 'Privacy policy', href: '/privacy' },
  { label: 'Refund policy', href: '/refunds' },
];

export function AdminSettingsPage({ data }: { data: SettingsPageData }) {
  const { settings, staff, siteUrl, stripe } = data;
  const [state, formAction, isPending] = useActionState(
    saveSettingsAction,
    EMPTY,
  );

  const [storeName, setStoreName] = useState(settings.storeName);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail ?? '');
  const [downloadLimit, setDownloadLimit] = useState(
    settings.defaultDownloadLimit,
  );
  const [stamp, setStamp] = useState(settings.defaultStampDownloads);
  const [active, setActive] = useState('store');

  const dirty =
    storeName !== settings.storeName ||
    supportEmail !== (settings.supportEmail ?? '') ||
    downloadLimit !== settings.defaultDownloadLimit ||
    stamp !== settings.defaultStampDownloads;

  function discard() {
    setStoreName(settings.storeName);
    setSupportEmail(settings.supportEmail ?? '');
    setDownloadLimit(settings.defaultDownloadLimit);
    setStamp(settings.defaultStampDownloads);
  }

  /*
   * Which section the reader is looking at. rootMargin pins the trigger
   * line near the top of the viewport, so the nav changes when a
   * heading reaches the top rather than when a tall section happens to
   * cover half the screen.
   */
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
        }
      },
      { rootMargin: '-80px 0px -70% 0px', threshold: 0 },
    );
    for (const section of SECTIONS) {
      const node = document.getElementById(section.id);
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, []);

  const staffRows = useMemo(
    () =>
      staff.map((person) => ({
        ...person,
        when: person.lastSeenAt
          ? dayFormatter.format(person.lastSeenAt)
          : 'Never',
      })),
    [staff],
  );

  return (
    <form action={formAction} className="flex flex-col gap-6 pb-28">
      <header>
        <nav aria-label="Breadcrumb" className="mb-4 text-sm">
          <Link
            href="/admin/dashboard"
            className="text-fg-muted hover:underline"
          >
            Admin
          </Link>
          <span className="text-fg-muted mx-2">/</span>
          <span className="text-fg font-medium">Settings</span>
        </nav>
        <h1 className="text-fg text-4xl font-bold tracking-tight">Settings</h1>
        <p className="text-fg-muted mt-2">
          How the store runs: payments, membership, downloads, emails and who
          can do what.
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,230px)_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className={`${CARD} sticky top-6 flex flex-col gap-1 p-3`}>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    active === section.id
                      ? 'bg-accent/10 text-accent'
                      : 'text-fg-muted hover:bg-bg-sunken'
                  }`}
                >
                  <span aria-hidden="true">{section.icon}</span>
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex flex-col gap-6">
          {/* ------------------------------------------------ Store */}
          <section id="store" className={CARD}>
            <h2 className="text-fg text-xl font-bold tracking-tight">Store</h2>
            <p className="text-fg-muted mt-1 text-sm">
              The basics buyers see on receipts and emails.
            </p>

            <div className="bg-bg-sunken mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl p-4">
              <div className="flex items-center gap-4">
                <span className="bg-accent text-fg-on-accent grid size-12 place-items-center rounded-xl font-bold">
                  IS
                </span>
                <div>
                  <p className="text-fg text-sm font-semibold">Store logo</p>
                  <p className="text-fg-muted text-sm">
                    Square image, at least 256 × 256
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled
                title="Nothing stores an uploaded logo yet."
                className="border-border-default text-fg-muted cursor-not-allowed rounded-lg border px-4 py-2 text-sm font-semibold opacity-60"
              >
                Replace
              </button>
            </div>

            <div className="mt-5 grid gap-5 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="storeName"
                  className="text-fg mb-1.5 block text-sm font-medium"
                >
                  Store name
                </label>
                <input
                  id="storeName"
                  name="storeName"
                  value={storeName}
                  maxLength={120}
                  onChange={(event) => setStoreName(event.target.value)}
                  className={FIELD}
                />
              </div>

              <div>
                <label
                  htmlFor="siteUrl"
                  className="text-fg mb-1.5 block text-sm font-medium"
                >
                  Web address
                </label>
                {/* Set by the deployment, so it is shown, not edited. */}
                <input
                  id="siteUrl"
                  value={siteUrl}
                  disabled
                  className={LOCKED}
                />
              </div>

              <div>
                <label
                  htmlFor="supportEmail"
                  className="text-fg mb-1.5 block text-sm font-medium"
                >
                  Support email
                </label>
                <input
                  id="supportEmail"
                  name="supportEmail"
                  type="email"
                  value={supportEmail}
                  placeholder="[support email address]"
                  onChange={(event) => setSupportEmail(event.target.value)}
                  className={FIELD}
                />
              </div>
            </div>

            <div className="mt-5 sm:w-1/3">
              <span className="text-fg mb-1.5 block text-sm font-medium">
                Currency
              </span>
              <div
                className={`${LOCKED} flex items-center justify-between gap-2`}
              >
                <span>US dollar (USD)</span>
                <span className="bg-bg-raised text-fg-muted rounded-md px-2 py-0.5 text-xs">
                  Set by Stripe
                </span>
              </div>
            </div>
          </section>

          {/* --------------------------------------------- Payments */}
          <section id="payments" className={CARD}>
            <h2 className="text-fg text-xl font-bold tracking-tight">
              Payments
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Card details never touch our servers. Stripe handles them.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#0f172a] p-5">
              <div className="flex items-center gap-4">
                <span className="bg-accent text-fg-on-accent grid size-11 place-items-center rounded-xl text-lg font-bold">
                  S
                </span>
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                    Stripe
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs ${
                        stripe.connected
                          ? 'bg-success/20 text-success'
                          : 'bg-warning/20 text-warning'
                      }`}
                    >
                      {stripe.connected ? '● Connected' : '● Not connected'}
                    </span>
                  </p>
                  <p className="text-sm text-white/70">
                    Card payments, membership billing, receipts and sales tax
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {/*
                  Which mode Stripe is in is decided by the key the
                  deployment holds, so this reports it rather than
                  offering to switch it. A toggle that looked live and
                  changed nothing would be worse than no toggle.
                */}
                <span className="flex items-center gap-1 rounded-lg bg-white/10 p-1 text-xs font-semibold">
                  <span
                    className={`rounded-md px-2.5 py-1 ${
                      stripe.mode === 'test'
                        ? 'bg-white text-[#0f172a]'
                        : 'text-white/70'
                    }`}
                  >
                    Test
                  </span>
                  <span
                    className={`rounded-md px-2.5 py-1 ${
                      stripe.mode === 'live'
                        ? 'bg-white text-[#0f172a]'
                        : 'text-white/70'
                    }`}
                  >
                    Live
                  </span>
                </span>
                <a
                  href="https://dashboard.stripe.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-accent text-fg-on-accent rounded-lg px-4 py-2 text-sm font-semibold"
                >
                  Open Stripe ↗
                </a>
              </div>
            </div>

            <div className={`${ROW} mt-4`}>
              <div className="flex-1">
                <p className="text-fg text-sm font-semibold">
                  Work out sales tax automatically
                </p>
                <p className="text-fg-muted text-sm">
                  Stripe adds the right tax at checkout for each buyer.
                </p>
                <NotBuilt>
                  Not switched on yet: checkout never asks Stripe to calculate
                  tax, so this would change nothing.
                </NotBuilt>
              </div>
              <input
                type="checkbox"
                disabled
                checked={false}
                readOnly
                aria-label="Work out sales tax automatically"
                className="size-5 opacity-50"
              />
            </div>
          </section>

          {/* ------------------------------------------- Membership */}
          <section id="membership" className={CARD}>
            <h2 className="text-fg text-xl font-bold tracking-tight">
              Membership
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Members read online. Only buyers can download.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {['Monthly', 'Yearly'].map((term) => (
                <div
                  key={term}
                  className="border-border-default rounded-xl border border-dashed p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-fg text-sm font-semibold">
                      {term}
                    </span>
                    <span className="bg-bg-sunken text-fg-muted rounded-md px-2 py-0.5 text-xs">
                      Not set up
                    </span>
                  </div>
                  <p className="text-fg-muted mt-3 text-2xl font-bold">
                    —
                    <span className="text-sm font-normal">
                      /{term === 'Monthly' ? 'month' : 'year'}
                    </span>
                  </p>
                  <button
                    type="button"
                    disabled
                    className="border-border-default text-fg-muted mt-3 cursor-not-allowed rounded-lg border px-4 py-2 text-sm font-semibold opacity-60"
                  >
                    Set up {term.toLowerCase()} plan
                  </button>
                </div>
              ))}
            </div>
            <NotBuilt>
              There is no plans table yet, so there is no price to show or edit.
              Memberships are granted by hand until one exists.
            </NotBuilt>

            <div className={`${ROW} mt-4`}>
              <div className="flex-1">
                <p className="text-fg text-sm font-semibold">
                  Member discount to own
                </p>
                <p className="text-fg-muted text-sm">
                  Taken off the price when a member buys a workbook.
                </p>
                <NotBuilt>
                  Checkout does not apply a member discount yet.
                </NotBuilt>
              </div>
              <span className={`${LOCKED} w-24 text-center`}>— %</span>
            </div>

            <div className={`${ROW} mt-3`}>
              <div className="flex-1">
                <p className="text-fg text-sm font-semibold">
                  Members can download
                </p>
                <p className="text-fg-muted text-sm">
                  Kept off on purpose: members read in the web app only.
                </p>
              </div>
              {/*
                Genuinely locked, and genuinely off. A membership grants
                read_online; downloading comes from a purchase. This is
                the one "locked" control on the page that describes
                something already enforced rather than something missing.
              */}
              <span className="bg-bg-sunken text-fg-muted rounded-lg px-3 py-1.5 text-sm font-medium">
                🔒 Locked off
              </span>
            </div>
          </section>

          {/* ------------------------------ Downloads & security */}
          <section id="downloads" className={CARD}>
            <h2 className="text-fg text-xl font-bold tracking-tight">
              Downloads &amp; security
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Defaults for every new workbook. Each one can change them.
            </p>

            <div className={`${ROW} mt-5`}>
              <div className="flex-1">
                <p className="text-fg text-sm font-semibold">
                  Downloads per purchase
                </p>
                <p className="text-fg-muted text-sm">
                  Staff can reset this for a buyer at any time.
                </p>
              </div>
              <div className="border-border-default flex items-center gap-1 rounded-lg border p-1">
                <button
                  type="button"
                  aria-label="Fewer downloads"
                  onClick={() => setDownloadLimit((n) => Math.max(1, n - 1))}
                  className="hover:bg-bg-sunken text-fg size-8 rounded-md text-lg"
                >
                  −
                </button>
                <span className="text-fg w-10 text-center text-sm font-semibold">
                  {downloadLimit}
                </span>
                <button
                  type="button"
                  aria-label="More downloads"
                  onClick={() => setDownloadLimit((n) => Math.min(100, n + 1))}
                  className="hover:bg-bg-sunken text-fg size-8 rounded-md text-lg"
                >
                  +
                </button>
              </div>
              <input
                type="hidden"
                name="defaultDownloadLimit"
                value={downloadLimit}
              />
            </div>

            <div className={`${ROW} mt-3`}>
              <label htmlFor="stamp" className="flex-1 cursor-pointer">
                <span className="text-fg block text-sm font-semibold">
                  Stamp buyer&apos;s name on every page
                </span>
                <span className="text-fg-muted block text-sm">
                  Adds name and order number. Discourages sharing.
                </span>
              </label>
              <input
                type="checkbox"
                id="stamp"
                name="defaultStampDownloads"
                checked={stamp}
                onChange={(event) => setStamp(event.target.checked)}
                className="accent-accent size-5 cursor-pointer"
              />
            </div>

            <div className={`${ROW} mt-3`}>
              <div className="flex-1">
                <p className="text-fg text-sm font-semibold">
                  Staff must use 2-step sign-in
                </p>
                <p className="text-fg-muted text-sm">
                  A code from an app on their phone, every time they sign in.
                </p>
                <NotBuilt>
                  Two-step sign-in is not built, so this cannot be required of
                  anyone yet.
                </NotBuilt>
              </div>
              <input
                type="checkbox"
                disabled
                checked={false}
                readOnly
                aria-label="Staff must use 2-step sign-in"
                className="size-5 opacity-50"
              />
            </div>
          </section>

          {/* ----------------------------------------------- Emails */}
          <section id="emails" className={CARD}>
            <h2 className="text-fg text-xl font-bold tracking-tight">
              Emails to buyers
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Sent automatically. Edit the words, not the logic.
            </p>

            {/*
              flex-nowrap: ROW wraps by design, but a long label here
              pushed Edit onto a line of its own. The label truncates
              instead, which keeps every card the same shape.
            */}
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {BUYER_EMAILS.map((email) => (
                <li key={email.label} className={`${ROW} flex-nowrap gap-3`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`${email.tint} grid size-9 shrink-0 place-items-center rounded-lg text-sm`}
                    >
                      ✉
                    </span>
                    <span className="text-fg truncate text-sm font-semibold">
                      {email.label}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled
                    className="text-fg-muted cursor-not-allowed text-sm font-semibold opacity-60"
                  >
                    Edit
                  </button>
                </li>
              ))}
            </ul>
            <NotBuilt>
              These are written in code, not stored as editable templates, so
              changing the words still means changing the codebase.
            </NotBuilt>
          </section>

          {/* ---------------------------------------- Team & roles */}
          <section id="team" className={CARD}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-fg text-xl font-bold tracking-tight">
                  Team &amp; roles
                </h2>
                <p className="text-fg-muted mt-1 text-sm">
                  Give each person only the access they need.
                </p>
              </div>
              {/*
                The design's "Invite someone". There is no invite flow -
                staff accounts are made with the staff:create script - so
                this goes to the screen where roles are actually changed
                rather than opening a dialog that cannot finish.
              */}
              <Link
                href="/admin/users"
                className="bg-accent text-fg-on-accent rounded-lg px-4 py-2 text-sm font-semibold"
              >
                Manage people
              </Link>
            </div>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-fg-muted border-border-default border-b text-xs">
                  <tr>
                    <th className="pb-3 font-medium">Person</th>
                    <th className="pb-3 font-medium">Role</th>
                    <th className="pb-3 font-medium">2-step</th>
                    <th className="pb-3 text-right font-medium">Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {staffRows.map((person) => (
                    <tr
                      key={person.id}
                      className="border-border-default border-b last:border-0"
                    >
                      <td className="py-3">
                        <span className="text-fg block font-semibold">
                          {person.name || person.email}
                          {person.isYou ? (
                            <span className="text-fg-muted font-normal">
                              {' '}
                              (you)
                            </span>
                          ) : null}
                        </span>
                        <span className="text-fg-muted block text-xs">
                          {person.email}
                        </span>
                      </td>
                      <td className="py-3">
                        <span className="bg-fg text-on-navy rounded-md px-2.5 py-1 text-xs font-semibold capitalize">
                          {person.role}
                        </span>
                      </td>
                      {/* Off for everyone, because it does not exist. */}
                      <td className="text-fg-muted py-3">Off</td>
                      <td className="text-fg-muted py-3 text-right">
                        {person.when}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className="border-border-default mt-5 grid gap-5 border-t pt-5 sm:grid-cols-3">
              {ROLE_BLURB.map((item) => (
                <div key={item.role}>
                  <dt className="text-fg text-sm font-semibold">{item.role}</dt>
                  <dd className="text-fg-muted mt-1 text-sm">{item.text}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* ----------------------------------------- Legal pages */}
          <section id="legal" className={CARD}>
            <h2 className="text-fg text-xl font-bold tracking-tight">
              Legal pages
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Linked in the store footer and at checkout.
            </p>

            <ul className="mt-5 grid gap-3 sm:grid-cols-3">
              {LEGAL_PAGES.map((page) => (
                <li key={page.href}>
                  <Link
                    href={page.href}
                    className={`${ROW} hover:bg-bg-sunken w-full`}
                  >
                    <span className="text-fg text-sm font-semibold">
                      {page.label}
                    </span>
                    <span aria-hidden="true" className="text-fg-muted">
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <NotBuilt>
              These are pages in the codebase, so they open the live page rather
              than an editor.
            </NotBuilt>
          </section>
        </div>
      </div>
      {/*
        The bar from the design, shown only when there is something to
        save or something to report. Fixed rather than sticky so it
        clears the page's own scrolling, and the form carries bottom
        padding so it never covers the last control.
      */}
      {dirty || state.error || state.done ? (
        <div className="fixed inset-x-0 bottom-6 z-20 mx-auto w-[min(1100px,calc(100%-3rem))]">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#0f172a] px-6 py-4 shadow-lg">
            <p className="flex items-center gap-2 text-sm font-medium text-white">
              {state.error ? (
                <>
                  <span className="text-danger" aria-hidden="true">
                    ●
                  </span>
                  {state.error}
                </>
              ) : state.done && !dirty ? (
                <>
                  <span className="text-success" aria-hidden="true">
                    ●
                  </span>
                  {state.done}
                </>
              ) : (
                <>
                  <span className="text-warning" aria-hidden="true">
                    ●
                  </span>
                  You have unsaved changes
                </>
              )}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={discard}
                disabled={!dirty || isPending}
                className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Discard
              </button>
              <button
                type="submit"
                disabled={!dirty || isPending}
                className="text-fg rounded-lg bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
              >
                {isPending ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </form>
  );
}
