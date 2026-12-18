'use client';

/**
 * admin-sign-out-button.tsx
 * The Sign out button on the My profile screen.
 *
 * A client component because signing out is a client call - Better
 * Auth clears the cookie in the browser and there is no /admin/sign-out
 * route to post to. Sends you to the admin sign-in page afterwards
 * rather than refreshing, which would land on a page the guard is about
 * to bounce you off anyway.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authClient } from '@/features/auth/client';

export function AdminSignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await authClient.signOut();
    router.push('/admin/sign-in');
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      className="border-border-default text-danger hover:bg-bg-sunken inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-60"
    >
      <span aria-hidden="true">↪</span> {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}
