/** Canonical settings route under the profile area. */
import type { Metadata } from 'next';
import SettingsPage from '../../account/settings/page';

export const metadata: Metadata = { title: 'Settings' };

export const dynamic = 'force-dynamic';

export default SettingsPage;
