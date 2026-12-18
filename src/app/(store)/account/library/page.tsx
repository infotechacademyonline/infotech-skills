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
 * The download button, and the two judgements behind it.
 *
 * A plain <a>, never <Link>. Next PREFETCHES a <Link> when it scrolls into
 * the viewport, and this href is a route handler that records a download
 * event and mints a signed URL before it answers. With <Link>, scrolling
 * the library past a row would count as a download of a file nobody asked
 * for - quietly wrecking the figures that 4.4's download limits are built
 * on. The rule generalises: never point <Link> at a route handler that
 * does something.
 *
 * And the button is only drawn when storage is actually configured. A
 * deployment without a bucket answers 503, so a button there would take
 * somebody to a plain-text error page and lose their place. The sentence
 * it is replaced by is the same promise this file has always made: a dead
 * button is a worse answer than an honest sentence.
 *
 * The reader (4.5) is a real page now, so every entitlement gets a "Read"
 * button - a membership because reading is all it grants, and a purchase
 * because owning a file is no reason to be made to download it before
 * looking at it.
 *
 * That one IS a <Link>. Unlike the download href, /reader/{slug} only
 * READS: prefetching it costs a page render that was about to happen
 * anyway and records nothing. The rule is about what a route DOES, not
 * about which component is nicer.
 */

import { BookOpen, Download, Eye, Library } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireUser } from '@/features/auth/server/session';
import { BuyerPageHeader } from '@/features/buyer/components/buyer-page-header';
import { downloadsAreConfigured } from '@/features/downloads/server';
import { entitlements } from '@/features/entitlements/server';
import { readerIsConfigured } from '@/features/reader/server';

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
  const user = await requireUser('/profile/library');
  const owned = await entitlements().listForUser(user.id);

  /*
   * Read once per render, not once per row. It is a cheap check of the
   * environment, but calling it inside the map would say, falsely, that
   * it could differ between workbooks.
   */
  const downloadsReady = downloadsAreConfigured();
  const readerReady = readerIsConfigured();

  return (
    <main className="bg-bg-sunken min-h-full">
      <BuyerPageHeader
        title="My Library"
        subtitle="Everything you own, ready to read online or download when you need it."
        active="library"
      />
      <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <p className="text-fg-muted mb-8 text-base">
          {owned.length === 0
            ? 'Anything you buy appears here.'
            : `${owned.length} ${owned.length === 1 ? 'product' : 'products'}, yours to come back to.`}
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
                          <p className="text-fg-muted mt-0.5 text-xs">
                            Access until {expiryFormatter.format(item.endsAt)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {item.access === 'download' &&
                        (downloadsReady ? (
                          <div className="flex flex-wrap gap-2">
                            <a
                              href={`/api/download/${item.productSlug}`}
                              className={buttonClasses('primary', 'sm')}
                              aria-label={`Download ${item.productTitle}`}
                            >
                              <Download className="size-4" aria-hidden="true" />
                              Workbook
                            </a>
                            {item.includesAnswerSheet && (
                              <a
                                href={`/api/download/${item.productSlug}?asset=answer-sheet`}
                                className={buttonClasses('outline', 'sm')}
                                aria-label={`Download the answer sheet for ${item.productTitle}`}
                              >
                                <Download
                                  className="size-4"
                                  aria-hidden="true"
                                />
                                Answer sheet
                              </a>
                            )}
                          </div>
                        ) : (
                          <span className="text-fg-subtle text-xs">
                            Downloads unavailable
                          </span>
                        ))}

                      {readerReady ? (
                        <Link
                          href={`/reader/${item.productSlug}`}
                          className={buttonClasses(
                            item.access === 'download' ? 'outline' : 'primary',
                            'sm',
                          )}
                          /* Every row says "Read", so the visible text alone
                           is ambiguous to anyone listing the page's links. */
                          aria-label={`Read ${item.productTitle} online`}
                        >
                          <BookOpen className="size-4" aria-hidden="true" />
                          Read
                        </Link>
                      ) : (
                        <span className="text-fg-subtle text-xs">
                          Reading unavailable
                        </span>
                      )}

                      <Link
                        href={`/products/${item.productSlug}`}
                        className={buttonClasses('outline', 'sm')}
                      >
                        View workbook
                      </Link>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}

        {owned.length > 0 && (
          <p className="text-fg-subtle mt-6 text-xs">
            {downloadsReady
              ? 'Download as often as you need, or read online without downloading anything.'
              : 'Downloads are not available right now. Your access is already recorded, so nothing here will need buying again.'}
          </p>
        )}
      </div>
    </main>
  );
}
