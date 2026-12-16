import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
export const metadata: Metadata = { title: 'Profile' };
export const dynamic = 'force-dynamic';
export default function ProfilePage() {
  redirect('/dashboard');
}
