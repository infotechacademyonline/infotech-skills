import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Accessibility statement' };
export const dynamic = 'force-dynamic';

export default function AccessibilityPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Accessibility statement"
      updated="Draft — review required"
    >
      <LegalSection title="Our goal">
        <p>
          We are building Infotech Skills toward WCAG 2.2 AA. The goal is a
          store, checkout, reader, and admin workspace that work with keyboard
          navigation, zoom, reduced motion, and assistive technology.
        </p>
      </LegalSection>
      <LegalSection title="Known limitations">
        <p>
          Digital product PDFs and third-party payment pages may have their own
          accessibility limitations. We are testing the reader and product
          materials separately and will document issues rather than hide them.
        </p>
      </LegalSection>
      <LegalSection title="Report a problem">
        <p>
          Replace this draft with the monitored accessibility contact and the
          approved response process. Include the page, task, assistive
          technology, and browser if you can.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
