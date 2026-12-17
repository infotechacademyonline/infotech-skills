'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import {
  type ReviewFormState,
  submitReviewAction,
} from '../server/reviews.actions';

const EMPTY: ReviewFormState = {};

export type ReviewSummary = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  createdAt: string;
  authorName: string;
};

export function ReviewPanel({
  productId,
  slug,
  reviews,
}: {
  productId: string;
  slug: string;
  reviews: readonly ReviewSummary[];
}) {
  const [state, action, pending] = useActionState(submitReviewAction, EMPTY);
  const average = reviews.length
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : 0;

  return (
    <section aria-labelledby="reviews" className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            Customer feedback
          </p>
          <h2 id="reviews" className="text-fg mt-2 text-2xl font-bold">
            Reviews and ratings
          </h2>
        </div>
        <p className="text-fg-muted text-sm">
          {reviews.length
            ? `${average.toFixed(1)} / 5 · ${reviews.length} reviews`
            : 'Be the first to review'}
        </p>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-3">
          {reviews.length === 0 ? (
            <p className="text-fg-muted rounded-2xl border border-dashed p-5 text-sm">
              Reviews from verified customers will appear here after moderation.
            </p>
          ) : (
            reviews.map((review) => (
              <article
                key={review.id}
                className="border-border-default rounded-2xl border p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-warm text-sm">
                    {'★'.repeat(review.rating)}
                    {'☆'.repeat(5 - review.rating)}
                    <span className="sr-only">
                      {review.rating} out of 5 stars
                    </span>
                  </p>
                  <p className="text-fg-subtle text-xs">{review.authorName}</p>
                </div>
                {review.title && (
                  <h3 className="text-fg mt-3 font-semibold">{review.title}</h3>
                )}
                <p className="text-fg-muted mt-2 text-sm leading-relaxed">
                  {review.body}
                </p>
              </article>
            ))
          )}
        </div>

        <form
          action={action}
          className="border-border-default bg-bg-raised rounded-2xl border p-5"
        >
          <input type="hidden" name="productId" value={productId} />
          <input type="hidden" name="slug" value={slug} />
          <label className="text-fg block text-sm font-medium">
            Rating
            <select
              name="rating"
              defaultValue="5"
              className="border-border-default bg-bg text-fg mt-2 w-full rounded-xl border px-3 py-2.5"
            >
              {[5, 4, 3, 2, 1].map((rating) => (
                <option key={rating} value={rating}>
                  {rating} / 5
                </option>
              ))}
            </select>
          </label>
          <label className="text-fg mt-4 block text-sm font-medium">
            Title (optional)
            <input
              name="title"
              maxLength={120}
              className="border-border-default bg-bg text-fg mt-2 w-full rounded-xl border px-3 py-2.5"
            />
          </label>
          <label className="text-fg mt-4 block text-sm font-medium">
            Your review
            <textarea
              name="body"
              required
              maxLength={2000}
              rows={5}
              className="border-border-default bg-bg text-fg mt-2 w-full rounded-xl border px-3 py-2.5"
            />
          </label>
          <button
            type="submit"
            disabled={pending}
            className={`${buttonClasses('primary', 'sm', 'mt-4 w-full', 'pill')} disabled:opacity-60`}
          >
            {pending ? 'Submitting…' : 'Submit review'}
          </button>
          {state.error && (
            <p role="alert" className="text-danger mt-3 text-xs">
              {state.error}
            </p>
          )}
          {state.done && (
            <p role="status" className="text-success mt-3 text-xs">
              {state.done}
            </p>
          )}
          <p className="text-fg-subtle mt-3 text-xs">
            Reviews are available to verified customers and are published after
            a quick moderation check.{' '}
            <Link
              href="/sign-in?returnTo=%2Fprofile"
              className="text-accent underline"
            >
              Sign in
            </Link>{' '}
            if needed.
          </p>
        </form>
      </div>
    </section>
  );
}
