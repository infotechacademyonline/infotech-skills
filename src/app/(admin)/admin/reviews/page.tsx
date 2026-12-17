import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';
import { requireEditor } from '@/features/admin/server/guard';
import { reviews } from '@/features/reviews/server';
import { moderateReviewAction } from '@/features/reviews/server/moderation.actions';

export const metadata: Metadata = { title: 'Reviews' };
export const dynamic = 'force-dynamic';

export default async function ReviewsPage() {
  await requireEditor();
  const pending = await reviews().listPending();

  return (
    <>
      <h1 className="text-fg mb-2 text-2xl font-bold tracking-tight">
        Reviews
      </h1>
      <p className="text-fg-muted mb-6 text-sm">
        Review customer feedback before it appears on a product page.
      </p>
      {pending.length === 0 ? (
        <Card className="p-6">
          <p className="text-fg-muted text-sm">
            No reviews waiting for moderation.
          </p>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-3 p-0">
          {pending.map((review) => (
            <li key={review.id}>
              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-fg font-semibold">
                      {review.productTitle}
                    </p>
                    <p className="text-warm mt-1 text-sm">
                      {'★'.repeat(review.rating)}
                      {'☆'.repeat(5 - review.rating)}
                    </p>
                  </div>
                  <p className="text-fg-subtle text-xs">
                    {review.authorName} · {review.authorEmail}
                  </p>
                </div>
                {review.title && (
                  <h2 className="text-fg mt-4 font-semibold">{review.title}</h2>
                )}
                <p className="text-fg-muted mt-2 text-sm leading-relaxed whitespace-pre-line">
                  {review.body}
                </p>
                <div className="mt-4 flex gap-2">
                  <form action={moderateReviewAction}>
                    <input type="hidden" name="id" value={review.id} />
                    <input type="hidden" name="status" value="published" />
                    <button
                      type="submit"
                      className="bg-accent text-fg-on-accent rounded-lg px-3 py-2 text-xs font-semibold"
                    >
                      Publish
                    </button>
                  </form>
                  <form action={moderateReviewAction}>
                    <input type="hidden" name="id" value={review.id} />
                    <input type="hidden" name="status" value="rejected" />
                    <button
                      type="submit"
                      className="border-border text-fg rounded-lg border px-3 py-2 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  </form>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
