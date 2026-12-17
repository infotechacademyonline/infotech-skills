import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Refund policy' };
export const dynamic = 'force-dynamic';

export default function RefundsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Refund policy"
      updated="Draft — review required"
    >
      <LegalSection title="Draft policy decision">
        <p>
          The blueprint proposes a 14-day refund for a file downloaded no more
          than once, with a broken-file exception. Membership refunds may need a
          separate rule. This is a proposed product decision, not an active
          promise until approved and published.
        </p>
      </LegalSection>
      <LegalSection title="How requests will work">
        <p>
          A production version should authenticate the requester, locate the
          order, check the approved eligibility rule, record a reason, and send
          the refund through the payment provider. Access changes should follow
          the signed refund or dispute webhook.
        </p>
      </LegalSection>
      <LegalSection title="Contact">
        <p>
          Add the approved support address, response timeframe, tax wording,
          statutory-rights language, and any country-specific exceptions here.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
