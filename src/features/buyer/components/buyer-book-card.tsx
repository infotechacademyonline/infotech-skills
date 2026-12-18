import { cn } from 'cn';
import { Download, LockKeyhole, Play, Star } from 'lucide-react';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { ProductCover } from '@/features/catalog/components/product-cover';

export function BuyerBookCover({
  slug,
  title,
  type = 'pdf',
  className,
}: {
  slug: string;
  title: string;
  type?: string;
  className?: string;
}) {
  return (
    <div className={cn('bg-navy-900 relative overflow-hidden', className)}>
      <ProductCover slug={slug} title={title} type={type} />
    </div>
  );
}

export function BuyerLibraryCard({
  slug,
  title,
  meta,
  state,
  readHref,
  downloadHref,
  priceLabel,
  className,
}: {
  slug: string;
  title: string;
  meta: string;
  state: 'owned' | 'membership' | 'for-sale';
  readHref?: string;
  downloadHref?: string;
  priceLabel?: string;
  className?: string;
}) {
  const isForSale = state === 'for-sale';
  return (
    <article
      className={cn(
        'border-border-default bg-bg-raised flex min-w-0 flex-col overflow-hidden rounded-3xl border shadow-sm',
        isForSale && 'bg-navy-900 border-navy-900 text-on-navy',
        className,
      )}
    >
      <div className="bg-accent-subtle relative m-3 aspect-[1.2/0.82] overflow-hidden rounded-2xl p-5">
        <BuyerBookCover
          slug={slug}
          title={title}
          className="mx-auto h-full w-3/5 rounded-md shadow-xl"
        />
        <span
          className={cn(
            'absolute top-3 left-3 rounded-full bg-white px-2.5 py-1 text-xs font-semibold shadow-sm',
            state === 'membership' ? 'text-accent' : 'text-success',
          )}
        >
          {state === 'membership' ? 'Membership' : 'Owned'}
        </span>
        {state === 'owned' && (
          <span className="text-fg absolute right-3 bottom-3 rounded-full bg-white px-2.5 py-1 text-xs font-semibold shadow-sm">
            <Star className="mr-1 inline size-3 fill-current" aria-hidden />
            Ready
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5 pt-2">
        <h3 className="font-display text-lg leading-tight font-bold">
          {title}
        </h3>
        <p
          className={cn(
            'text-fg-muted text-sm',
            isForSale && 'text-on-navy-muted',
          )}
        >
          {meta}
        </p>
        <div className="mt-auto flex gap-2 pt-2">
          {readHref && (
            <Link
              href={readHref}
              className={buttonClasses(
                isForSale ? 'outline' : 'default',
                'sm',
                'flex-1',
              )}
            >
              <Play className="size-4" aria-hidden />
              Read
            </Link>
          )}
          {downloadHref && (
            <a
              href={downloadHref}
              className={buttonClasses('outline', 'icon-sm')}
              aria-label={`Download ${title}`}
            >
              <Download className="size-4" aria-hidden />
            </a>
          )}
          {isForSale && priceLabel && (
            <span className="text-fg inline-flex items-center rounded-md bg-white px-3 text-sm font-semibold">
              {priceLabel}
            </span>
          )}
        </div>
        {state === 'membership' && (
          <p className="text-fg-subtle text-xs">
            <LockKeyhole className="mr-1 inline size-3" aria-hidden />
            Read online with membership
          </p>
        )}
      </div>
    </article>
  );
}
