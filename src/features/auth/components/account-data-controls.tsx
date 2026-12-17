'use client';

import { useActionState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import {
  type AccountDataFormState,
  redactAccountAction,
} from '../server/account-data.actions';

const EMPTY: AccountDataFormState = {};

export function AccountDataControls() {
  const [state, action, pending] = useActionState(redactAccountAction, EMPTY);

  return (
    <div className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm sm:p-7">
      <h2 className="text-fg font-semibold">Your data</h2>
      <p className="text-fg-muted mt-1 text-sm">
        Export a copy of your profile, library, orders, and active sessions.
        Deleting your account removes credentials and access while keeping
        legally required order history with personal details redacted.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <a
          href="/api/account/export"
          download="infotech-skills-account.json"
          className={buttonClasses('secondary', 'sm', undefined, 'pill')}
        >
          Export my data
        </a>
      </div>
      <form
        action={action}
        className="border-border-default mt-6 border-t pt-5"
      >
        <label className="text-fg block text-sm font-medium">
          Delete and redact this account
          <input
            name="confirmation"
            required
            autoComplete="off"
            placeholder="Type DELETE MY ACCOUNT"
            className="border-border-default bg-bg text-fg mt-2 w-full rounded-xl border px-3 py-2.5 text-sm"
          />
        </label>
        <p className="text-fg-subtle mt-2 text-xs">
          This signs you out everywhere and cannot be undone.
        </p>
        <button
          type="submit"
          disabled={pending}
          className="bg-danger text-danger-fg mt-4 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
        >
          {pending ? 'Redacting account…' : 'Delete account'}
        </button>
        {state.error && (
          <p role="alert" className="text-danger mt-3 text-sm">
            {state.error}
          </p>
        )}
      </form>
    </div>
  );
}
