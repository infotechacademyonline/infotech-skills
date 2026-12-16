/** Canonical combined profile and account page. */
import type { Metadata } from 'next';
import AccountPage from '../account/page';

export const metadata: Metadata = {
  title: 'Profile',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default function ProfilePage() {
  return <AccountPage returnTo="/profile" />;
}
