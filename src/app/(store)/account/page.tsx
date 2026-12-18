import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Profile',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/** The buyer account now lives at /profile; keep old bookmarks useful. */
export default function AccountRedirect() {
  redirect('/profile');
}
