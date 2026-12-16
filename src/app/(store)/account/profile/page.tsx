import type { Metadata } from 'next';
import { AccountNav } from '@/features/auth/components/account-nav';
import { ProfileForm } from '@/features/auth/components/profile-form';
import { requireUser } from '@/features/auth/server/session';
export const metadata: Metadata = { title: 'Profile' };
export const dynamic = 'force-dynamic';
export default async function ProfilePage() {
  const user = await requireUser('/account/profile');
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6 sm:py-14">
      <div>
        <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
          Account
        </p>
        <h1 className="text-fg mt-2 text-3xl font-bold tracking-tight">
          Your profile
        </h1>
        <p className="text-fg-muted mt-2 text-sm">
          Keep your identity and contact details up to date.
        </p>
      </div>
      <AccountNav />
      <ProfileForm initialName={user.name} email={user.email} />
    </main>
  );
}
