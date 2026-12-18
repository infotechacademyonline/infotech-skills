/** Canonical combined profile and account page. */
import type { Metadata } from 'next';
import { BuyerProfilePage } from '@/features/buyer/components/buyer-profile-page';

export const metadata: Metadata = {
  title: 'Profile',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default function ProfilePage() {
  return <BuyerProfilePage />;
}
