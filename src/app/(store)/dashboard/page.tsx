/** The canonical customer dashboard route. */
import AccountPage from '../account/page';

export const dynamic = 'force-dynamic';

export default function DashboardPage() {
  return <AccountPage returnTo="/dashboard" />;
}
