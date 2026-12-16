/**
 * The canonical staff dashboard route.
 *
 * /admin remains a compatibility entry point, but the dashboard itself has
 * a stable, explicit URL so the sidebar never sends staff to an ambiguous
 * landing page.
 */
import AdminOverviewPage from '../page';

export const dynamic = 'force-dynamic';

export default AdminOverviewPage;
