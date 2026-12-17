import type { Metadata } from 'next';
import { LegalPage, LegalSection } from '@/features/legal/legal-page';

export const metadata: Metadata = { title: 'Terms of sale' };
export const dynamic = 'force-dynamic';

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms of sale"
      updated="Draft — review required"
    >
      <LegalSection title="Using Infotech Skills">
        <p>
          Infotech Skills provides digital learning products, including
          downloadable files and online reading experiences. You may use a
          purchased product for your own learning and internal work. Do not
          resell, share, publicly post, or redistribute the files.
        </p>
      </LegalSection>
      <LegalSection title="Accounts and access">
        <p>
          Keep your sign-in details private and tell us promptly if you think
          somebody else has used your account. Access can be limited or ended
          when a payment is reversed, a product is misused, or the law requires
          us to act.
        </p>
      </LegalSection>
      <LegalSection title="Digital delivery">
        <p>
          After payment confirmation, your products appear in your library.
          Download links may expire and download limits may apply. We may
          publish corrected or updated editions while preserving the access
          promised for your purchase.
        </p>
      </LegalSection>
      <LegalSection title="Contact and approval">
        <p>
          Replace this draft with the legal entity name, governing law, support
          address, refund terms, tax treatment, and any required consumer
          cancellation language before accepting live orders.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
