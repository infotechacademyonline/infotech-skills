/**
 * admin-profile-page.tsx
 * The My profile screen: who you are, how you sign in, and what the
 * admin emails you.
 * Called by: src/app/(admin)/admin/profile/page.tsx.
 *
 * A SERVER component. The three cards that need interactivity are
 * client components of their own, so the page itself ships no
 * JavaScript for the hero, the session list or the activity feed.
 */

import Link from 'next/link';
import { endOtherSessionsAction } from '@/features/auth/server/sessions.actions';
import type { ActiveSession } from '@/features/auth/server/sessions.service';
import type { StaffProfile } from '../server/profile';
import { AdminSignOutButton } from './admin-sign-out-button';
import { ProfileDetailsForm } from './profile-details-form';
import { AppearanceCard, NotificationsCard } from './profile-preferences';

/** One entry in "Your recent changes". */
export interface ProfileActivity {
  id: string;
  summary: string;
  at: Date;
}

/**
 * Initials for the avatar.
 *
 * Built from the split names when they exist and the email when they do
 * not, so a row the migration could not split still shows a letter
 * rather than an empty purple square.
 */
function initialsOf(profile: StaffProfile): string {
  const first = profile.firstName?.trim()?.[0];
  const last = profile.lastName?.trim()?.[0];
  if (first || last) return `${first ?? ''}${last ?? ''}`.toUpperCase();
  return profile.email.slice(0, 2).toUpperCase();
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  editor: 'Editor',
  support: 'Support',
  customer: 'Customer',
};

/*
 * Dates on the server with a fixed format, for the same reason the
 * session list does it: the server and the browser disagree about the
 * visitor's locale, and React calls that a hydration error.
 */
const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function AdminProfilePage({
  profile,
  sessions,
  activity,
  timeZones,
}: {
  profile: StaffProfile;
  sessions: ActiveSession[];
  activity: ProfileActivity[];
  timeZones: string[];
}) {
  const others = sessions.filter((session) => !session.isCurrent);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <nav aria-label="Breadcrumb" className="text-sm">
          <Link
            href="/admin/dashboard"
            className="text-fg-muted hover:underline"
          >
            Admin
          </Link>
          <span className="text-fg-muted mx-2">/</span>
          <span className="text-fg font-medium">My profile</span>
        </nav>

        <AdminSignOutButton />
      </header>

      {/* Hero */}
      <section className="bg-bg-raised border-border-default overflow-hidden rounded-2xl border">
        <div
          className="h-32 bg-[#0f172a]"
          /*
           * The design's constellation. Drawn as a repeating gradient
           * rather than an image so it needs no asset and stays crisp at
           * any width; decorative, so it is hidden from screen readers.
           */
          aria-hidden="true"
          style={{
            backgroundImage:
              'radial-gradient(circle at 70% 40%, rgba(59,130,246,0.45) 0 2px, transparent 3px), radial-gradient(circle at 82% 25%, rgba(59,130,246,0.5) 0 3px, transparent 4px), radial-gradient(circle at 93% 55%, rgba(59,130,246,0.35) 0 2px, transparent 3px), linear-gradient(120deg, transparent 60%, rgba(30,58,138,0.55) 75%, transparent 90%)',
          }}
        />

        <div className="flex flex-wrap items-end justify-between gap-4 px-6 pb-6">
          <div className="flex items-end gap-5">
            <div className="relative -mt-12">
              <div className="border-bg-raised bg-accent text-fg-on-accent flex size-24 items-center justify-center rounded-3xl border-4 text-3xl font-bold">
                {initialsOf(profile)}
              </div>
              <button
                type="button"
                disabled
                title="Uploading a picture is not built yet."
                aria-label="Change your picture"
                className="bg-fg text-on-navy absolute -right-1 bottom-1 flex size-8 items-center justify-center rounded-xl text-xs opacity-60"
              >
                📷
              </button>
            </div>

            <div className="pb-1">
              <h1 className="text-fg text-3xl font-bold tracking-tight">
                {profile.name || profile.email}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="bg-fg text-on-navy rounded-md px-2.5 py-1 text-xs font-semibold">
                  {ROLE_LABEL[profile.role] ?? profile.role}
                </span>
                {/*
                  No "2-step on" badge. The design shows one, and showing
                  it here would be a claim about this account's security
                  that nothing in the codebase backs - see the card below.
                */}
                <span className="text-fg-muted text-sm">{profile.email}</span>
              </div>
            </div>
          </div>

          <Link
            href="/admin/audit"
            className="border-border-default text-fg hover:bg-bg-sunken rounded-lg border px-4 py-2 text-sm font-semibold"
          >
            My activity
          </Link>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <ProfileDetailsForm
            firstName={profile.firstName ?? ''}
            lastName={profile.lastName ?? ''}
            email={profile.email}
            timeZone={profile.timeZone}
            timeZones={timeZones}
          />

          <section className="bg-bg-raised border-border-default rounded-2xl border p-6">
            <h2 className="text-fg text-xl font-bold tracking-tight">
              Sign-in &amp; security
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Staff accounts can change money and files, so they need extra
              care.
            </p>

            <div className="border-border-default mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4">
              <div className="flex items-center gap-4">
                <span
                  aria-hidden="true"
                  className="bg-bg-sunken flex size-11 items-center justify-center rounded-xl text-lg"
                >
                  🔑
                </span>
                <div>
                  <p className="text-fg text-sm font-semibold">Password</p>
                  <p className="text-fg-muted text-sm">
                    Use a long one you don&apos;t use anywhere else.
                  </p>
                </div>
              </div>
              <Link
                href="/forgot-password"
                className="border-border-default text-fg hover:bg-bg-sunken rounded-lg border px-4 py-2 text-sm font-semibold"
              >
                Change password
              </Link>
            </div>

            {/*
              The design draws this row green, reading "2-step sign-in is
              on", with a Backup codes button. Two-step sign-in does not
              exist in this codebase - no plugin, no secret, no codes - so
              drawing it green would tell a staff member their account is
              protected by something that is not there. It says what is
              true instead, in the same row the design put it in.
            */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
              <div className="flex items-center gap-4">
                <span
                  aria-hidden="true"
                  className="flex size-11 items-center justify-center rounded-xl bg-amber-100 text-lg dark:bg-amber-500/20"
                >
                  📱
                </span>
                <div>
                  <p className="text-fg text-sm font-semibold">
                    2-step sign-in is off
                  </p>
                  <p className="text-fg-muted text-sm">
                    Not built yet. When it is, a code from your authenticator
                    app will be asked for each time you sign in.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled
                className="border-border-default text-fg-muted cursor-not-allowed rounded-lg border px-4 py-2 text-sm font-semibold opacity-60"
              >
                Backup codes
              </button>
            </div>

            <h3 className="text-fg-muted mt-6 text-xs font-semibold tracking-wider uppercase">
              Where you&apos;re signed in
            </h3>

            <ul className="mt-3 flex flex-col gap-3">
              {sessions.map((session) => (
                <li
                  key={session.id}
                  className="border-border-default flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                >
                  <div className="flex items-center gap-4">
                    <span
                      aria-hidden="true"
                      className="bg-bg-sunken flex size-11 items-center justify-center rounded-xl text-lg"
                    >
                      🖥️
                    </span>
                    <div>
                      <p className="text-fg text-sm font-semibold">
                        {session.device}
                      </p>
                      <p className="text-fg-muted text-sm">
                        {session.isCurrent
                          ? 'This device · active now'
                          : `Last seen ${dayFormatter.format(session.lastSeenAt)} UTC`}
                      </p>
                    </div>
                  </div>
                  {session.isCurrent ? (
                    <span className="text-success flex items-center gap-1.5 text-sm font-medium">
                      <span aria-hidden="true">●</span> Current
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>

            {/*
              Only offered when there is something to end. The design
              shows the link beneath a single current session, where it
              would do nothing at all.
            */}
            {others.length > 0 ? (
              <form action={endOtherSessionsAction} className="mt-4">
                <button
                  type="submit"
                  className="text-danger text-sm font-semibold hover:underline"
                >
                  Sign out of all other devices
                </button>
              </form>
            ) : (
              <p className="text-fg-muted mt-4 text-sm">
                This is the only device you are signed in on.
              </p>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-6">
          <NotificationsCard preferences={profile.notifications} />
          <AppearanceCard appearance={profile.appearance} />

          <section className="rounded-2xl bg-[#0f172a] p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xs font-semibold tracking-wider text-white/70 uppercase">
                Your recent changes
              </h2>
              <Link
                href="/admin/audit"
                className="text-sm font-medium text-white/80 hover:text-white"
              >
                All →
              </Link>
            </div>

            {activity.length === 0 ? (
              <p className="mt-4 text-sm text-white/60">
                Nothing yet. What you change in the admin shows up here.
              </p>
            ) : (
              <ul className="mt-4 flex flex-col gap-3">
                {activity.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-baseline justify-between gap-4"
                  >
                    <span className="text-sm text-white">{entry.summary}</span>
                    <span className="shrink-0 text-sm text-white/60">
                      {dayFormatter.format(entry.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
