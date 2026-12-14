'use client';

/**
 * role-control.tsx
 * The one control that hands out access to the panel.
 *
 * A Client Component for the same reason the grant and revoke forms are
 * - `useActionState` keeps what the action returned, so a refusal is
 * read as a sentence instead of a page that reloads looking identical
 * whether it worked or not. That matters more here than anywhere else
 * in the panel: the refusals are the feature.
 *
 * The choices are computed on the server and passed in. The menu is a
 * VIEW of the policy, never a second copy of it - the action re-checks
 * every rule regardless, because a Server Action is a POST endpoint
 * that anyone can call without going near this component.
 */
import { useActionState } from 'react';
import { Card } from '@/components/ui/card';
import { type AdminFormState, setMemberRoleAction } from './actions';

const EMPTY: AdminFormState = {};

export function RoleControl({
  email,
  currentRole,
  choices,
  reasonIfNone,
}: {
  email: string;
  currentRole: string;
  choices: readonly string[];
  /** Why there is nothing to choose, when there is nothing to choose. */
  reasonIfNone: string | null;
}) {
  const [state, action, pending] = useActionState(setMemberRoleAction, EMPTY);

  return (
    <Card className="mb-6 p-5">
      <p className="text-fg text-sm font-semibold">Role</p>
      <p className="text-fg-muted mt-1 text-xs">
        They are <strong>{currentRole}</strong>. Anything above customer can
        open this panel, and every change is written to the audit log against
        your name.
      </p>

      {choices.length === 0 ? (
        <p className="text-fg-muted mt-3 text-xs">{reasonIfNone}</p>
      ) : (
        <form action={action} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="email" value={email} />

          <label className="text-sm">
            <span className="text-fg mb-1 block font-medium">Change to</span>
            <select
              name="nextRole"
              defaultValue={choices[0]}
              className="border-border bg-surface text-fg rounded-md border px-3 py-2 text-sm"
            >
              {choices.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            disabled={pending}
            className="bg-accent text-accent-fg rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            {pending ? 'Changing…' : 'Change role'}
          </button>
        </form>
      )}

      {state.error ? (
        <p role="alert" className="text-danger mt-2 text-xs">
          {state.error}
        </p>
      ) : null}

      {state.done ? (
        <p role="status" className="text-success mt-2 text-xs">
          {state.done}
        </p>
      ) : null}
    </Card>
  );
}
