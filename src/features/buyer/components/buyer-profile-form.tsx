'use client';

import { useState } from 'react';
import { authClient } from '@/features/auth/client';

function splitName(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}

export function BuyerProfileForm({
  initialName,
  email,
}: {
  initialName: string;
  email: string;
}) {
  const initial = splitName(initialName);
  const [first, setFirst] = useState(initial.first);
  const [last, setLast] = useState(initial.last);
  const [state, setState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const initials = `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase() || 'IS';

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = `${first.trim()} ${last.trim()}`.trim();
    if (name.length < 2) {
      setError('Add your name before saving.');
      return;
    }
    setSaving(true);
    setState(null);
    setError(null);
    const result = await authClient.updateUser({ name });
    if (result.error)
      setError(result.error.message || 'Could not save your details.');
    else setState('Saved.');
    setSaving(false);
  }

  return (
    <form
      onSubmit={save}
      className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="font-display text-2xl font-bold">Your details</h2>
        <button
          type="submit"
          disabled={saving}
          className="bg-accent text-fg-on-accent rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      <div className="mt-6 flex items-center gap-4">
        <div className="bg-accent text-fg-on-accent shadow-accent grid size-20 place-items-center rounded-3xl text-2xl font-extrabold">
          {initials}
        </div>
        <div>
          <p className="text-fg font-semibold">Profile photo</p>
          <p className="text-fg-muted text-sm">
            Your initials appear beside reviews and orders.
          </p>
        </div>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="text-fg text-sm font-medium">
          First name
          <input
            required
            value={first}
            onChange={(event) => setFirst(event.target.value)}
            className="border-border-default bg-bg mt-2 block w-full rounded-xl border px-3 py-3 text-sm"
            autoComplete="given-name"
          />
        </label>
        <label className="text-fg text-sm font-medium">
          Last name
          <input
            value={last}
            onChange={(event) => setLast(event.target.value)}
            className="border-border-default bg-bg mt-2 block w-full rounded-xl border px-3 py-3 text-sm"
            autoComplete="family-name"
          />
        </label>
      </div>
      <div className="border-border-default mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
        <div>
          <p className="text-fg text-sm font-semibold">Email</p>
          <p className="text-fg-muted text-sm">{email}</p>
        </div>
        <span className="bg-success/10 text-success rounded-full px-3 py-1 text-xs font-semibold">
          ✓ Verified
        </span>
      </div>
      <p className="text-fg-subtle mt-4 text-xs">
        Keep your name current so your profile and review activity stay
        recognisable across the marketplace.
      </p>
      {error && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {error}
        </p>
      )}
      {state && (
        <p role="status" className="text-success mt-3 text-sm">
          {state}
        </p>
      )}
    </form>
  );
}
