'use client';

/**
 * reader-view.tsx
 * Turning the pages. The only part of the reader that runs in a browser.
 *
 * It is handed page NUMBERS and sizes, never image URLs. Each page is
 * fetched from /api/reader/{slug}/pages/{n}, which checks the
 * entitlement again, marks the page with the member's code and redirects
 * to a link that lasts a minute. Nothing here can reach a page the
 * server would not hand over, and nothing here holds a URL long enough
 * for it to be worth passing on.
 */
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import type { ReaderDocumentRole } from './server/reader.service';

export interface ReaderPage {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
}

/** How many pages ahead to warm. The blueprint asks for two. */
const PREFETCH_AHEAD = 2;

function pageUrl(
  slug: string,
  pageNumber: number,
  zoomed: boolean,
  documentRole: ReaderDocumentRole,
): string {
  return `/api/reader/${encodeURIComponent(slug)}/pages/${pageNumber}?size=${
    zoomed ? 'zoom' : 'reading'
  }&document=${documentRole === 'answer_sheet' ? 'answer-sheet' : 'workbook'}`;
}

export function ReaderView({
  slug,
  title,
  pages,
  documentRole = 'workbook',
}: {
  slug: string;
  title: string;
  pages: ReaderPage[];
  documentRole?: ReaderDocumentRole;
}) {
  const [current, setCurrent] = useState(1);
  const [zoomed, setZoomed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const last = pages.length;
  const page = pages[current - 1] ?? pages[0];

  const go = useCallback(
    (to: number) => {
      setCurrent((was) => {
        const next = Math.min(Math.max(to, 1), last);
        if (next !== was) setLoaded(false);
        return next;
      });
    },
    [last],
  );

  /*
   * Keyboard, because a reader that needs a mouse is not a reader. The
   * handler is on the window rather than a focused element so the keys
   * work the moment the page opens, and it stands aside when somebody is
   * typing or holding a modifier - otherwise Ctrl+F would turn a page.
   */
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return;
      }

      switch (event.key) {
        case 'ArrowRight':
        case 'PageDown':
          event.preventDefault();
          go(current + 1);
          break;
        case 'ArrowLeft':
        case 'PageUp':
          event.preventDefault();
          go(current - 1);
          break;
        case 'Home':
          event.preventDefault();
          go(1);
          break;
        case 'End':
          event.preventDefault();
          go(last);
          break;
        default:
          break;
      }
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, go, last]);

  /*
   * Warm the next pages so a page turn is instant.
   *
   * A plain Image() rather than <link rel="prefetch">, because each of
   * these requests MARKS a page and stores it: the first visit pays
   * about 300 ms for it, and doing that work just before it is wanted is
   * the whole point. It is deliberately only two pages - every prefetch
   * is a watermarked copy kept in the bucket forever, so prefetching a
   * whole workbook would bill for pages nobody read.
   */
  const warmed = useRef(new Set<string>());

  useEffect(() => {
    for (let ahead = 1; ahead <= PREFETCH_AHEAD; ahead += 1) {
      const next = current + ahead;
      if (next > last) break;

      const url = pageUrl(slug, next, zoomed, documentRole);
      if (warmed.current.has(url)) continue;

      warmed.current.add(url);
      const image = new Image();
      image.src = url;
    }
  }, [current, documentRole, last, slug, zoomed]);

  if (!page) return null;

  /* The box is sized from the page's own proportions BEFORE the image
     arrives, so the layout does not jump when it does. */
  const ratio = `${page.widthPt} / ${page.heightPt}`;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-fg truncate text-lg font-semibold">{title}</h1>
          <p className="text-fg-muted text-xs" aria-live="polite">
            Page {current} of {last}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setZoomed((was) => !was);
              setLoaded(false);
            }}
            className={buttonClasses('outline', 'sm')}
            aria-pressed={zoomed}
          >
            {zoomed ? (
              <ZoomOut className="size-4" aria-hidden="true" />
            ) : (
              <ZoomIn className="size-4" aria-hidden="true" />
            )}
            {zoomed ? 'Fit to width' : 'Zoom in'}
          </button>

          <Link
            href={`/reader/${slug}${documentRole === 'answer_sheet' ? '?document=workbook' : '?document=answer-sheet'}`}
            className={buttonClasses('outline', 'sm')}
          >
            {documentRole === 'answer_sheet' ? 'Workbook' : 'Answer sheet'}
          </Link>
        </div>
      </div>

      <div
        className="bg-surface-subtle relative mx-auto w-full overflow-hidden rounded-md border"
        style={{ aspectRatio: ratio, maxWidth: zoomed ? '100%' : '48rem' }}
      >
        {!loaded && (
          <span className="text-fg-subtle absolute inset-0 grid place-items-center">
            <Loader2 className="size-6 animate-spin" aria-hidden="true" />
            <span className="sr-only">Loading page {current}</span>
          </span>
        )}

        {/*
          A plain <img>, not next/image. The source is a route handler
          that redirects to a signed URL which expires in sixty seconds;
          next/image would try to fetch, optimise and CACHE that, which
          means caching one member's marked page and serving it to
          another.
        */}
        {/* biome-ignore lint/performance/noImgElement: a signed URL that
            expires in 60s must not be optimised or cached per-member */}
        <img
          key={`${current}-${zoomed}`}
          src={pageUrl(slug, current, zoomed, documentRole)}
          alt={`Page ${current} of ${title}`}
          onLoad={() => setLoaded(true)}
          className="h-full w-full object-contain"
          draggable={false}
        />
      </div>

      <div className="mt-4 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => go(current - 1)}
          disabled={current <= 1}
          className={buttonClasses('outline', 'sm')}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          Previous
        </button>

        <label className="text-fg-muted flex items-center gap-2 text-xs">
          <span className="sr-only">Go to page</span>
          <input
            type="number"
            min={1}
            max={last}
            value={current}
            onChange={(event) => {
              const asked = Number.parseInt(event.target.value, 10);
              if (Number.isInteger(asked)) go(asked);
            }}
            className="border-border bg-surface text-fg w-16 rounded-md border px-2 py-1 text-center text-sm"
          />
          <span aria-hidden="true">/ {last}</span>
        </label>

        <button
          type="button"
          onClick={() => go(current + 1)}
          disabled={current >= last}
          className={buttonClasses('outline', 'sm')}
        >
          Next
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </main>
  );
}
