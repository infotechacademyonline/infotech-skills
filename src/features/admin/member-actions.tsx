'use client';

/**
 * member-actions.tsx
 * The grant and revoke forms.
 *
 * A Client Component because it reports back - `useActionState` keeps
 * whatever the action returned, so staff see "done" or the reason it
 * refused, instead of a page that silently reloads looking identical
 * whether the grant worked or not.
 *
 * The email is passed in rather than typed again. Re-typing it is how
 * somebody grants a workbook to the wrong person while reading the
 * right person's record on the same screen.
 */
import { useActionState } from 'react';
import { Card } from '@/components/ui/card';
import {
  type AdminFormState,
  grantEntitlementAction,
  revokeEntitlementAction,
} from './actions';

const EMPTY: AdminFormState = {};

const ACCESS = [
  { value: 'download', label: 'Download' },
  { value: 'read_online', label: 'Read online' },
];

function Result({ state }: { state: AdminFormState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-danger mt-2 text-xs">
        {state.error}
      </p>
    );
  }

  if (state.done) {
    /*
     * status, not alert: this is confirmation, and a screen reader
     * should hear it without having the current task interrupted.
     */
    return (
      <p role="status" className="text-fg-muted mt-2 text-xs">
        {state.done}
      </p>
    );
  }

  return null;
}

export function MemberActions({ email }: { email: string }) {
  const [grantState, grant, granting] = useActionState(
    grantEntitlementAction,
    EMPTY,
  );
  const [revokeState, revoke, revoking] = useActionState(
    revokeEntitlementAction,
    EMPTY,
  );

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Card className="p-5">
        <h3 className="text-fg mb-1 text-sm font-semibold">Grant access</h3>
        <p className="text-fg-muted mb-3 text-xs">
          Recorded as a manual grant, so a later refund sweep leaves it alone.
        </p>

        <form action={grant} className="flex flex-col gap-2">
          <input type="hidden" name="email" value={email} />

          <label className="text-xs">
            <span className="text-fg mb-1 block font-medium">
              Workbook slug
            </span>
            <input
              name="slug"
              required
              placeholder="trace-incident-investigation"
              className="border-border bg-surface text-fg w-full rounded-md border px-2 py-1.5 text-sm"
            />
          </label>

          <label className="text-xs">
            <span className="text-fg mb-1 block font-medium">Access</span>
            <select
              name="access"
              className="border-border bg-surface text-fg w-full rounded-md border px-2 py-1.5 text-sm"
            >
              {ACCESS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            disabled={granting}
            className="bg-accent text-accent-fg mt-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60"
          >
            {granting ? 'Granting…' : 'Grant'}
          </button>
        </form>

        <Result state={grantState} />
      </Card>

      <Card className="p-5">
        <h3 className="text-fg mb-1 text-sm font-semibold">Revoke access</h3>
        <p className="text-fg-muted mb-3 text-xs">
          Marks the grant revoked rather than deleting it, so why they lost
          access stays answerable.
        </p>

        <form action={revoke} className="flex flex-col gap-2">
          <input type="hidden" name="email" value={email} />

          <label className="text-xs">
            <span className="text-fg mb-1 block font-medium">
              Workbook slug
            </span>
            <input
              name="slug"
              required
              placeholder="trace-incident-investigation"
              className="border-border bg-surface text-fg w-full rounded-md border px-2 py-1.5 text-sm"
            />
          </label>

          <label className="text-xs">
            <span className="text-fg mb-1 block font-medium">Access</span>
            <select
              name="access"
              className="border-border bg-surface text-fg w-full rounded-md border px-2 py-1.5 text-sm"
            >
              {ACCESS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            disabled={revoking}
            className="border-border text-fg mt-1 rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60"
          >
            {revoking ? 'Revoking…' : 'Revoke'}
          </button>
        </form>

        <Result state={revokeState} />
      </Card>
    </div>
  );
}
