'use client';

/**
 * profile-details-form.tsx
 * The Personal details card: names, the locked email, and the time zone.
 * Called by: admin-profile-page.tsx.
 *
 * A client component for one reason - the Save button has to show that
 * it is saving, and the card has to say whether it worked. Everything
 * else on it is a plain input that a server component could have
 * rendered.
 */

import { useActionState } from 'react';
import type { AdminFormState } from '../actions';
import { savePersonalDetailsAction } from '../profile-actions';

const EMPTY: AdminFormState = {};

const FIELD =
  'border-border-default bg-bg-raised text-fg focus:border-accent focus:ring-accent/30 w-full rounded-xl border px-4 py-3 text-sm outline-none focus:ring-2';

export function ProfileDetailsForm({
  firstName,
  lastName,
  email,
  timeZone,
  timeZones,
}: {
  firstName: string;
  lastName: string;
  email: string;
  timeZone: string | null;
  timeZones: string[];
}) {
  const [state, formAction, isPending] = useActionState(
    savePersonalDetailsAction,
    EMPTY,
  );

  return (
    <form
      action={formAction}
      className="bg-bg-raised border-border-default rounded-2xl border p-6"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-fg text-xl font-bold tracking-tight">
          Personal details
        </h2>
        <button
          type="submit"
          disabled={isPending}
          className="bg-accent text-fg-on-accent rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60"
        >
          {isPending ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="firstName"
            className="text-fg mb-1.5 block text-sm font-medium"
          >
            First name
          </label>
          <input
            id="firstName"
            name="firstName"
            defaultValue={firstName}
            maxLength={80}
            className={FIELD}
          />
        </div>

        <div>
          <label
            htmlFor="lastName"
            className="text-fg mb-1.5 block text-sm font-medium"
          >
            Last name
          </label>
          <input
            id="lastName"
            name="lastName"
            defaultValue={lastName}
            maxLength={80}
            className={FIELD}
          />
        </div>

        <div>
          <label
            htmlFor="email"
            className="text-fg mb-1.5 block text-sm font-medium"
          >
            Email
          </label>
          <div className="relative">
            {/*
              Disabled, not readonly, and not posted at all. The action
              never reads an email from this form, so the lock is a fact
              about the server rather than a hint to the browser.
            */}
            <input
              id="email"
              value={email}
              disabled
              className={`${FIELD} bg-bg-sunken text-fg-muted pr-10`}
            />
            <span
              aria-hidden="true"
              className="text-fg-muted absolute inset-y-0 right-3 flex items-center text-sm"
            >
              🔒
            </span>
          </div>
          <p className="text-fg-muted mt-1.5 text-xs">
            Only another admin can change a staff email.
          </p>
        </div>

        <div>
          <label
            htmlFor="timeZone"
            className="text-fg mb-1.5 block text-sm font-medium"
          >
            Time zone
          </label>
          <select
            id="timeZone"
            name="timeZone"
            defaultValue={timeZone ?? ''}
            className={FIELD}
          >
            <option value="">Choose your time zone</option>
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <p className="text-fg-muted mt-1.5 text-xs">
            Used for times in the admin and the audit log.
          </p>
        </div>
      </div>

      {state.error ? (
        <p className="text-danger mt-4 text-sm">{state.error}</p>
      ) : null}
      {state.done ? (
        <p className="text-success mt-4 text-sm">{state.done}</p>
      ) : null}
    </form>
  );
}
