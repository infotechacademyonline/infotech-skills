import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Privacy policy' };
export const dynamic = 'force-dynamic';

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy policy"
      updated="Draft — review required"
    >
      <LegalSection title="Information we use">
        <p>
          We may process your name, email address, account and session data,
          purchases, library access, download events, support messages, and
          technical information needed to secure the service.
        </p>
      </LegalSection>
      <LegalSection title="Why we use it">
        <p>
          We use information to create accounts, deliver products, process
          payments, provide support, prevent abuse, keep records, and improve
          the store where you have given the required permission.
        </p>
      </LegalSection>
      <LegalSection title="Service providers and transfers">
        <p>
          The final notice must name the payment, storage, email, hosting,
          monitoring, analytics, and customer-support providers actually used in
          production, together with the applicable transfer safeguards.
        </p>
      </LegalSection>
      <LegalSection title="Your choices and rights">
        <p>
          Add the approved process for access, correction, export, deletion,
          objection, marketing preferences, identity verification, response
          times, and the correct privacy contact before launch.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
