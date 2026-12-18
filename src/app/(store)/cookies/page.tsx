import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Cookie policy' };
export const dynamic = 'force-dynamic';

export default function CookiesPage() {
  return (
    <LegalPage eyebrow="Legal" title="Cookie policy" updated="18 December 2026">
      <LegalSection title="Essential storage">
        <p>
          The application may use cookies or local storage for authentication,
          security, checkout continuity, theme preferences, and your cart. These
          are required for requested features to work.
        </p>
      </LegalSection>
      <LegalSection title="Optional measurement">
        <p>
          Optional analytics are disabled by default. If measurement tools are
          enabled later, we will identify them here, explain their purpose and
          provide a way to withdraw consent.
        </p>
      </LegalSection>
      <LegalSection title="Change your choice">
        <p>
          Clear this site's storage or contact support@infotechskills.com if you
          need help resetting your optional-consent choice.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
