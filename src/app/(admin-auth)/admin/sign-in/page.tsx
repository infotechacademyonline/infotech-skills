/** Dedicated sign-in entry point for staff. */
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/features/auth/components/auth-shell';
import { SignInForm } from '@/features/auth/components/sign-in-form';
import { canUseAdminPanel } from '@/features/auth/roles';
import { googleIsConfigured } from '@/features/auth/server/auth';
import {
  getCurrentUser,
  isSafeReturnPath,
} from '@/features/auth/server/session';

export const metadata: Metadata = {
  title: 'Admin sign in',
  description: 'Sign in to the Infotech Skills admin workspace.',
  robots: { index: false, follow: false, nocache: true },
};

export const dynamic = 'force-dynamic';

export default async function AdminSignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const requested = isSafeReturnPath(params.returnTo)
    ? params.returnTo
    : undefined;
  const returnTo = requested?.startsWith('/admin/')
    ? requested
    : '/admin/dashboard';

  const user = await getCurrentUser();
  if (user) redirect(canUseAdminPanel(user.role) ? returnTo : '/dashboard');

  return (
    <main className="bg-bg-sunken min-h-dvh py-8 sm:py-14">
      <div className="mx-auto mb-6 max-w-5xl px-4 sm:px-6">
        <p className="text-accent text-center text-xs font-semibold tracking-[0.22em] uppercase">
          Infotech Skills · Staff access
        </p>
      </div>
      <AuthShell
        title="Admin workspace sign in"
        lead="Use your staff credentials to manage products, orders, members, and audit records."
        panelHeading="A focused workspace for running the marketplace."
      >
        <SignInForm
          returnTo={returnTo}
          errorCallbackURL="/admin/sign-in"
          showSignUp={false}
          googleEnabled={googleIsConfigured()}
        />
      </AuthShell>
    </main>
  );
}
