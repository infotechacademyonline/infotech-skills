'use client';
import { useState } from 'react';
import { authClient } from '../client';
export function ProfileForm({
  initialName,
  email,
}: {
  initialName: string;
  email: string;
}) {
  const [name, setName] = useState(initialName);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setStatus(null);
    setError(null);
    const result = await authClient.updateUser({ name: name.trim() });
    if (result.error)
      setError(result.error.message || 'Could not update your profile.');
    else setStatus('Profile updated.');
    setSaving(false);
  }
  return (
    <form
      onSubmit={save}
      className="bg-bg-raised border-border-default rounded-2xl border p-5 shadow-sm sm:p-7"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Full name
          </span>
          <input
            required
            minLength={2}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="border-border-default bg-bg text-fg w-full rounded-xl border px-3 py-2.5 text-sm"
            autoComplete="name"
          />
        </label>
        <div>
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Email address
          </span>
          <p className="border-border-default bg-bg-sunken text-fg-muted rounded-xl border px-3 py-2.5 text-sm">
            {email}
          </p>
          <p className="text-fg-subtle mt-1 text-xs">
            Your sign-in email is managed securely.
          </p>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-danger mt-4 text-sm">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="text-success mt-4 text-sm">
          {status}
        </p>
      )}
      <div className="mt-6 flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="bg-accent text-fg-on-accent rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save profile'}
        </button>
      </div>
    </form>
  );
}
