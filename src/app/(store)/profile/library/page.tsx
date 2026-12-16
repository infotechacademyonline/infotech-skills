/** Canonical library route under the profile area. */
import type { Metadata } from 'next';
import LibraryPage from '../../account/library/page';

export const metadata: Metadata = {
  title: 'Your library',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default LibraryPage;
