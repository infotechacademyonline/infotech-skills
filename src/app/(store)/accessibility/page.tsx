import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Accessibility statement' };
export const dynamic = 'force-dynamic';

export default function AccessibilityPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Accessibility statement"
      updated="18 December 2026"
    >
      <LegalSection title="Our goal">
        <p>
          Infotech Skills is designed toward WCAG 2.2 AA. The store, checkout,
          reader and account pages support keyboard navigation, responsive zoom,
          reduced motion preferences and semantic labels.
        </p>
      </LegalSection>
      <LegalSection title="Known limitations">
        <p>
          Product PDFs and third-party payment pages may have limitations of
          their own. If you find a problem, tell us what page or file you were
          using so we can provide an accessible alternative where possible.
        </p>
      </LegalSection>
      <LegalSection title="Report a problem">
        <p>
          Email support@infotechskills.com with the page, task, assistive
          technology and browser if you can. We aim to acknowledge reports
          within two business days.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
