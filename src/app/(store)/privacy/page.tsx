import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Privacy policy' };
export const dynamic = 'force-dynamic';

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy policy"
      updated="18 December 2026"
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
      <LegalSection title="Service providers">
        <p>
          We use payment, storage, email and hosting providers to operate the
          store. They receive only the information needed for the service they
          provide and are expected to protect it under their own terms.
        </p>
      </LegalSection>
      <LegalSection title="Your choices and rights">
        <p>
          You can update your profile, export your account data, or request
          deletion and redaction from your Profile page. Email
          support@infotechskills.com if you cannot sign in or need help with a
          request.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
