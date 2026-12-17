/**
 * reader/[slug]/page.tsx
 * Reading a workbook online, one page at a time.
 * Called by: the library's "Read online" button.
 *
 * Blueprint section 12. This is a Server Component, and the split is the
 * point: the entitlement check, the page list and the member's identity
 * never leave the server, while only the turning of pages happens in the
 * browser. The client is handed a list of page numbers and sizes - never
 * a URL to an image, and never anything that would let it ask for a page
 * the member is not entitled to.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buttonClasses } from '@/components/ui/button';
import { requireUser } from '@/features/auth/server/session';
import { ReaderView } from '@/features/reader/reader-view';
import {
  type ReaderDocumentRole,
  reader,
  readerIsConfigured,
} from '@/features/reader/server';

export const metadata: Metadata = {
  title: 'Reading',
  /* A workbook nobody but one member can see has no business in an
     index, and the title would leak what they bought. */
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

function Unavailable({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-16 text-center sm:px-6">
      <p className="text-fg mb-6 text-base">{children}</p>
      <Link href="/profile/library" className={buttonClasses('outline', 'sm')}>
        Back to your library
      </Link>
    </main>
  );
}

export default async function ReaderPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ document?: string }>;
}) {
  const { slug } = await params;
  const search = searchParams ? await searchParams : {};
  const documentRole: ReaderDocumentRole =
    search.document === 'answer-sheet' ? 'answer_sheet' : 'workbook';

  /* Sends them to sign in and brings them back HERE afterwards, rather
     than dumping them on the account page having lost their place. */
  const user = await requireUser(
    documentRole === 'answer_sheet'
      ? `/reader/${slug}?document=answer-sheet`
      : `/reader/${slug}`,
  );

  if (!readerIsConfigured()) {
    return (
      <Unavailable>
        The reader is not available right now. Nothing is wrong with your access
        — please try again shortly.
      </Unavailable>
    );
  }

  const opening = await reader().openingFor({
    slug,
    userId: user.id,
    documentRole,
  });

  switch (opening.status) {
    case 'ready':
      break;

    case 'unpublished':
      return (
        <Unavailable>
          This workbook has no published edition yet. It will appear here as
          soon as it does.
        </Unavailable>
      );

    default:
      /*
       * One answer for "no such workbook" and "not yours", exactly as the
       * page route does. Telling them apart would let anyone map the
       * catalogue by visiting slugs.
       */
      notFound();
  }

  if (opening.pages.length === 0) {
    return (
      <Unavailable>
        This edition has no pages to read. If that seems wrong, tell us and we
        will look into it.
      </Unavailable>
    );
  }

  return (
    <ReaderView
      slug={slug}
      title={opening.title}
      pages={opening.pages}
      documentRole={documentRole}
    />
  );
}
