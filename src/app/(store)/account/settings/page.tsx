import type { Metadata } from 'next';
import { BuyerProfilePage } from '@/features/buyer/components/buyer-profile-page';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

export default BuyerProfilePage;
