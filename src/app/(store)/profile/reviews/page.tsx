import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/features/auth/server/session';
import { BuyerBookCover } from '@/features/buyer/components/buyer-book-card';
import { BuyerPageHeader } from '@/features/buyer/components/buyer-page-header';
import { catalog } from '@/features/catalog/server';
import { entitlements } from '@/features/entitlements/server';
import { ReviewPanel } from '@/features/reviews/components/review-panel';
import { reviews } from '@/features/reviews/server';

export const metadata: Metadata = {
  title: 'My reviews',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function ReviewsPage() {
  const user = await requireUser('/profile/reviews');
  const owned = await entitlements().listForUser(user.id);
  const reviewable = await Promise.all(
    owned.slice(0, 3).map(async (item) => {
      const product = await catalog().getProductPage(item.productSlug);
      if (!product) return null;
      const published = await reviews().listPublished(product.id);
      return { item, product, published };
    }),
  );
  const items = reviewable.filter((entry): entry is NonNullable<typeof entry> =>
    Boolean(entry),
  );

  return (
    <main className="bg-bg-sunken min-h-full">
      <BuyerPageHeader
        title="My reviews"
        subtitle="Review products you own. Your words help other learners choose well."
        active="reviews"
      />
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {items.length === 0 ? (
          <div className="border-border-default bg-bg-raised rounded-3xl border p-10 text-center shadow-sm">
            <h2 className="font-display text-2xl font-bold">
              Nothing to review yet
            </h2>
            <p className="text-fg-muted mx-auto mt-2 max-w-md text-sm">
              Buy or claim a product, then come back here to share what you
              learned.
            </p>
            <Link
              href="/shop"
              className="bg-accent text-fg-on-accent mt-5 inline-flex rounded-xl px-5 py-3 text-sm font-semibold"
            >
              Browse the shop
            </Link>
          </div>
        ) : (
          <div className="grid gap-6">
            {items.map(({ item, product, published }) => (
              <section
                key={item.id}
                className="border-border-default bg-bg-raised overflow-hidden rounded-3xl border shadow-sm"
              >
                <div className="grid gap-0 lg:grid-cols-[18rem_1fr]">
                  <div className="bg-accent-subtle flex min-h-64 items-center justify-center p-8">
                    <BuyerBookCover
                      slug={item.productSlug}
                      title={item.productTitle}
                      className="h-56 w-40 rounded-xl shadow-xl"
                    />
                  </div>
                  <div className="p-5 sm:p-7">
                    <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
                      Ready for your review
                    </p>
                    <h2 className="font-display mt-2 text-2xl font-bold">
                      How was {product.title}?
                    </h2>
                    <ReviewPanel
                      productId={product.id}
                      slug={product.slug}
                      reviews={published.map((review) => ({
                        ...review,
                        createdAt: review.createdAt.toISOString(),
                        authorName: review.authorName ?? 'Customer',
                      }))}
                    />
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
