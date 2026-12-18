/**
 * (admin)/admin/reviews/page.tsx
 * The moderation queue, and the rules that govern it.
 *
 * Nothing a customer writes reaches a product page until somebody here
 * approves it, so this screen is the whole of the shop's review policy
 * in practice. The rules panel states that policy next to the queue
 * rather than leaving it to be inferred from behaviour.
 */

import { Check, Star } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Avatar, displayNameOf } from '@/components/ui/avatar';
import {
  EmptyState,
  PageHead,
  PageStat,
  StatRow,
} from '@/features/admin/components/page-chrome';
import { requireEditor } from '@/features/admin/server/guard';
import { reviews } from '@/features/reviews/server';
import { moderateReviewAction } from '@/features/reviews/server/moderation.actions';

export const metadata: Metadata = { title: 'Reviews' };
export const dynamic = 'force-dynamic';

const ZONE = 'Africa/Lagos';

function day(date: Date): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(
    new Date(),
  );
  const mine = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(
    date,
  );

  if (mine === today) return 'today';

  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: ZONE,
  }).format(date);
}

/** Five stars, filled to the rating. */
function Stars({ rating }: { rating: number }) {
  return (
    <span
      className="inline-flex gap-0.5"
      role="img"
      aria-label={`${rating} out of 5`}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={
            star <= rating
              ? 'fill-warm text-warm size-4'
              : 'text-border-strong size-4'
          }
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export default async function ReviewsPage() {
  await requireEditor();

  const [pending, counts] = await Promise.all([
    reviews().listPending(),
    reviews().counts(),
  ]);

  return (
    <>
      <PageHead
        eyebrow="People"
        title="Reviews"
        blurb="Only verified buyers can review. Nothing appears on the store until you approve it."
      />

      <StatRow>
        <PageStat
          label="Waiting for you"
          value={counts.waiting}
          tone={counts.waiting > 0 ? 'dark' : 'plain'}
        />
        <PageStat label="Approved" value={counts.approved} />
        <PageStat label="Hidden" value={counts.hidden} />
        <PageStat
          label="Store rating"
          value={
            counts.averageRating === null
              ? 'Not yet'
              : counts.averageRating.toFixed(1)
          }
        />
      </StatRow>

      {/*
        [min-w-0] A grid child is min-width:auto by default, so it grows
        to fit its widest content instead of letting an inner
        overflow-x-auto scroll. That one missing rule both stretched the
        dashboard past the viewport and clipped the last table column
        elsewhere. The class name carries the fix; this says why.
      */}
      <div className="grid items-start gap-5 xl:grid-cols-[1.9fr_1fr] [&>*]:min-w-0">
        <section>
          <h2 className="text-fg mb-3 font-semibold">Queue</h2>

          {pending.length === 0 ? (
            <EmptyState
              icon={<Check className="size-5" />}
              title="You're all caught up"
              blurb="This is how the queue looks when nothing is waiting. New reviews show up here."
            />
          ) : (
            <ul className="flex list-none flex-col gap-4 p-0">
              {pending.map((review) => (
                <li
                  key={review.id}
                  className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        name={review.authorName}
                        email={review.authorEmail}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-fg font-semibold">
                          {displayNameOf(review.authorName, review.authorEmail)}
                        </p>
                        <p className="text-fg-muted text-xs">
                          Reviewing{' '}
                          <span className="text-accent font-medium">
                            {review.productTitle}
                          </span>{' '}
                          · {day(review.createdAt)}
                        </p>
                      </div>
                    </div>

                    {/*
                      Not decoration. The store only accepts reviews
                      from people who own the product, so this chip is
                      a statement about where the review came from -
                      and it is the reason a reader should believe it.
                    */}
                    <span className="bg-success/10 text-success inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold">
                      <Check className="size-3" /> Verified buyer
                    </span>
                  </div>

                  <div className="bg-bg-sunken mt-4 rounded-xl p-4">
                    <Stars rating={review.rating} />
                    {review.title ? (
                      <h3 className="text-fg mt-2 font-semibold">
                        {review.title}
                      </h3>
                    ) : null}
                    <p className="text-fg-muted mt-2 text-sm leading-relaxed whitespace-pre-line">
                      {review.body}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <form action={moderateReviewAction}>
                      <input type="hidden" name="id" value={review.id} />
                      <input type="hidden" name="status" value="published" />
                      <button
                        type="submit"
                        className="bg-success inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
                      >
                        <Check className="size-4" /> Approve
                      </button>
                    </form>

                    <form action={moderateReviewAction}>
                      <input type="hidden" name="id" value={review.id} />
                      <input type="hidden" name="status" value="rejected" />
                      <button
                        type="submit"
                        className="text-danger hover:bg-danger/10 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors"
                      >
                        Hide
                      </button>
                    </form>

                    <Link
                      href={`/admin/users?q=${encodeURIComponent(review.authorEmail)}`}
                      className="border-border-default text-fg hover:border-accent hover:text-accent ml-auto rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors"
                    >
                      See the buyer
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-5">
          <aside className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
            <h2 className="text-fg font-semibold">Review rules</h2>

            <Rule
              title="Verified buyers only"
              blurb="Always on"
              state="locked"
            />
            <Rule
              title="Hold for approval"
              blurb="Check every review first"
              state="on"
            />
            <Rule
              title="Email me new reviews"
              blurb="Sent to the admin inbox"
              state="off"
            />

            {/*
              Stated rather than implied by three controls that do not
              move. These are how the shop behaves today, in code; the
              switches become real with the Settings page.
            */}
            <p className="text-fg-subtle mt-4 text-xs">
              These describe how the store behaves now. Changing them needs the
              Settings page, which is not built yet.
            </p>
          </aside>

          <aside className="bg-navy-900 rounded-2xl p-5">
            <p className="text-on-navy-subtle text-[10px] font-semibold tracking-[0.18em] uppercase">
              On the product page
            </p>
            <div className="mt-3 flex items-center gap-2">
              <Stars rating={0} />
              <span className="text-on-navy-muted text-sm">
                {counts.approved === 0
                  ? 'Hidden until the first approval'
                  : `${counts.approved} shown`}
              </span>
            </div>
            <p className="text-on-navy-muted mt-3 text-sm leading-relaxed">
              Stars and review counts only appear once a workbook has an
              approved review. Never post fake or paid reviews.
            </p>
          </aside>
        </div>
      </div>
    </>
  );
}

function Rule({
  title,
  blurb,
  state,
}: {
  title: string;
  blurb: string;
  state: 'locked' | 'on' | 'off';
}) {
  return (
    <div className="border-border-default flex items-center justify-between gap-4 border-b py-3 last:border-0">
      <div className="min-w-0">
        <p className="text-fg text-sm font-medium">{title}</p>
        <p className="text-fg-muted text-xs">{blurb}</p>
      </div>
      <span
        className={
          state === 'off'
            ? 'border-border-strong size-5 shrink-0 rounded border'
            : state === 'locked'
              ? 'bg-bg-sunken text-fg-subtle grid size-5 shrink-0 place-items-center rounded'
              : 'bg-accent text-fg-on-accent grid size-5 shrink-0 place-items-center rounded'
        }
        role="img"
        aria-label={
          state === 'off' ? 'off' : state === 'locked' ? 'always on' : 'on'
        }
      >
        {state === 'off' ? null : <Check className="size-3.5" />}
      </span>
    </div>
  );
}
