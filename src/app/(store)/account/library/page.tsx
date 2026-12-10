/**
 * account/library/page.tsx
 * Everything this person is entitled to.
 * Called by: the account page, and the header's account menu.
 *
 * This is the first page built on the entitlements table from step 2.3,
 * and it is deliberately a READ of that table rather than of orders. The
 * difference matters: an order is a thing that happened once, and an
 * entitlement is a permission that is true now. A library listed from
 * orders would keep showing a refunded workbook, because the order still
 * happened.
 *
 * The listing includes products that have been soft-deleted from the
 * catalogue. Somebody who bought a workbook that has since been withdrawn
 * still owns it, and hiding it here would be indistinguishable, from
 * their side, from having it taken away.
 *
 * Nothing here can be downloaded yet - the private bucket, signed URLs and
 * PDF stamping are phase 4. Rather than show a button that does nothing,
 * each row says plainly what the entitlement allows and that delivery is
 * still to come. A dead button is a worse answer than an honest sentence.
 */

import { BookOpen, Download, Eye, Library } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireUser } from '@/features/auth/server/session';
import { entitlements } from '@/features/entitlements/server';

export const metadata: Metadata = {
  title: 'Your library',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/* The two access levels, said in words a buyer would use. */
const ACCESS_COPY: Record<string, { label: string; Icon: typeof Eye }> = {
  download: { label: 'Download and read online', Icon: Download },
  read_online: { label: 'Read online', Icon: Eye },
};

/* Where the entitlement came from. "manual" is deliberately vague in the
   UI - "Added by our team" is true and reads better than the enum. */
const SOURCE_COPY: Record<string, string> = {
  purchase: 'Bought',
  membership: 'Included with membership',
  manual: 'Added by our team',
};

const expiryFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

export default async function LibraryPage() {
  const user = await requireUser('/account/library');
  const owned = await entitlements().listForUser(user.id);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
      <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
        Your library
      </h1>
      <p className="text-fg-muted mb-8 text-base">
        {owned.length === 0
          ? 'Workbooks you buy will appear here.'
          : `${owned.length} ${owned.length === 1 ? 'workbook' : 'workbooks'}, yours to come back to.`}
      </p>

      {owned.length === 0 ? (
        <Card className="flex flex-col items-start gap-4 p-8">
          <span className="bg-accent-subtle text-accent grid size-11 place-items-center rounded-md">
            <Library className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-fg font-semibold">Nothing here yet</p>
            <p className="text-fg-muted mt-1 text-sm">
              Once you buy a workbook it stays in your library for good — you
              can come back and download it again whenever you need to.
            </p>
          </div>
          <Link href="/shop" className={buttonClasses('primary', 'default')}>
            Browse workbooks
          </Link>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-3 p-0">
          {owned.map((item) => {
            const access = ACCESS_COPY[item.access] ?? {
              label: item.access,
              Icon: BookOpen,
            };

            return (
              <li key={item.id}>
                <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="bg-accent-subtle text-accent mt-0.5 grid size-9 shrink-0 place-items-center rounded-md">
                      <access.Icon className="size-4" aria-hidden="true" />
                    </span>

                    <div className="min-w-0">
                      <p className="text-fg text-sm font-semibold">
                        {item.productTitle}
                      </p>
                      <p className="text-fg-muted mt-1 text-xs">
                        {access.label}
                        {' · '}
                        {SOURCE_COPY[item.source] ?? item.source}
                      </p>

                      {/*
                        Only shown when there IS an end date. A permanent
                        purchase has endsAt null, and printing "Expires:
                        never" would invite the question it answers.
                      */}
                      {item.endsAt && (
                        <p className="text-warm mt-0.5 text-xs">
                          Access until {expiryFormatter.format(item.endsAt)}
                        </p>
                      )}
                    </div>
                  </div>

                  <Link
                    href={`/workbooks/${item.productSlug}`}
                    className={buttonClasses('outline', 'sm', 'shrink-0')}
                  >
                    View workbook
                  </Link>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {owned.length > 0 && (
        <p className="text-fg-subtle mt-6 text-xs">
          Downloads and the online reader arrive with phase 4. Your access is
          already recorded, so nothing here will need buying again.
        </p>
      )}
    </main>
  );
}
