import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Cookie policy' };
export const dynamic = 'force-dynamic';

export default function CookiesPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Cookie policy"
      updated="Draft — review required"
    >
      <LegalSection title="Essential storage">
        <p>
          The application may use cookies or local storage for authentication,
          security, checkout continuity, theme preferences, and your cart. These
          are required for requested features to work.
        </p>
      </LegalSection>
      <LegalSection title="Optional measurement">
        <p>
          Optional analytics are disabled by default in this implementation. If
          they are added, the final policy must identify each provider, purpose,
          retention period, and the control used to withdraw consent.
        </p>
      </LegalSection>
      <LegalSection title="Change your choice">
        <p>
          Clear this site's storage or contact support for help resetting your
          optional-consent choice. A production release should also provide a
          persistent privacy-preferences control in the footer.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
