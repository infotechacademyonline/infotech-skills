import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Refund policy' };
export const dynamic = 'force-dynamic';

export default function RefundsPage() {
  return (
    <LegalPage eyebrow="Legal" title="Refund policy" updated="18 December 2026">
      <LegalSection title="Digital products">
        <p>
          Contact us within 14 days of purchase if a file is materially
          corrupted, inaccessible or materially different from its listing. We
          may ask you to describe the problem so we can repair access first.
          Refunds are not available after extensive downloading or sharing.
        </p>
      </LegalSection>
      <LegalSection title="Membership and payment issues">
        <p>
          If a payment is duplicated, charged incorrectly or disputed, email
          support@infotechskills.com with the receipt email and order number. We
          will review the payment and, where approved, issue the refund through
          the original payment provider. Provider processing times may apply.
        </p>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Send requests to support@infotechskills.com. Please do not send full
          card numbers or passwords in a support message.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
