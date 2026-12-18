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
    <main className="bg-navy-900 text-on-navy min-h-screen">
      <div className="flex min-h-16 items-center justify-between gap-4 border-b border-white/10 px-4 sm:px-7">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href="/dashboard"
            className="text-on-navy-muted hover:text-on-navy text-sm"
          >
            ← Library
          </Link>
          <span className="h-7 w-px bg-white/15" aria-hidden />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold sm:text-base">{title}</h1>
            <p className="text-on-navy-muted truncate text-xs">
              {documentRole === 'answer_sheet'
                ? 'Answer sheet'
                : 'Online reader'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setZoomed((was) => !was);
              setLoaded(false);
            }}
            className="text-on-navy inline-flex h-10 items-center gap-2 rounded-xl bg-white/10 px-3 text-sm font-semibold"
            aria-pressed={zoomed}
          >
            {zoomed ? (
              <ZoomOut className="size-4" aria-hidden="true" />
            ) : (
              <ZoomIn className="size-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {zoomed ? 'Fit to width' : 'Zoom in'}
            </span>
          </button>
          <Link
            href={`/reader/${slug}${documentRole === 'answer_sheet' ? '?document=workbook' : '?document=answer-sheet'}`}
            className="text-on-navy inline-flex h-10 items-center rounded-xl bg-white/10 px-3 text-sm font-semibold"
          >
            {documentRole === 'answer_sheet' ? 'Workbook' : 'Answer sheet'}
          </Link>
        </div>
      </div>

      <div className="grid min-h-[calc(100vh-4rem)] lg:grid-cols-[18rem_1fr]">
        <aside className="hidden border-r border-white/10 p-6 lg:block">
          <p className="text-cobalt-300 text-xs font-bold tracking-[0.18em] uppercase">
            Your progress
          </p>
          <div className="mt-4 flex items-center gap-3">
            <div className="h-2 flex-1 rounded-full bg-white/10">
              <div
                className="bg-cobalt-300 h-2 rounded-full"
                style={{ width: `${Math.round((current / last) * 100)}%` }}
              />
            </div>
            <span className="text-sm font-semibold">
              {Math.round((current / last) * 100)}%
            </span>
          </div>
          <p className="text-cobalt-300 mt-9 text-xs font-bold tracking-[0.18em] uppercase">
            Contents
          </p>
          <ol className="mt-4 space-y-2">
            {pages.map((item) => (
              <li key={item.pageNumber}>
                <button
                  type="button"
                  onClick={() => go(item.pageNumber)}
                  className={
                    item.pageNumber === current
                      ? 'text-navy-900 flex w-full items-center rounded-xl bg-white px-3 py-3 text-left text-sm font-semibold'
                      : 'text-on-navy-muted flex w-full items-center rounded-xl px-3 py-3 text-left text-sm hover:bg-white/10'
                  }
                >
                  <span className="mr-3">
                    {item.pageNumber < current
                      ? '✓'
                      : item.pageNumber === current
                        ? '◉'
                        : '○'}
                  </span>
                  Page {item.pageNumber}
                </button>
              </li>
            ))}
          </ol>
          {documentRole === 'workbook' && (
            <Link
              href={`/reader/${slug}?document=answer-sheet`}
              className="text-on-navy-muted hover:text-on-navy mt-8 inline-flex items-center gap-2 text-sm"
            >
              <span aria-hidden>▣</span> Answer sheet{' '}
              <span className="rounded-full border border-white/15 px-2 py-0.5 text-xs">
                Buyers
              </span>
            </Link>
          )}
        </aside>

        <section className="flex flex-col items-center px-4 py-8 sm:px-8 lg:px-12">
          <div
            className="text-on-navy-muted mb-5 flex items-center gap-3 text-sm"
            aria-live="polite"
          >
            <span className="sr-only">
              Page {current} of {last}
            </span>
            <span>Page</span>
            <label>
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
                className="text-on-navy w-14 rounded-lg bg-white/10 px-2 py-1 text-center"
              />
            </label>
            <span>of {last}</span>
          </div>
          <div
            className="relative w-full overflow-hidden rounded-xl bg-white shadow-2xl"
            style={{ aspectRatio: ratio, maxWidth: zoomed ? '64rem' : '52rem' }}
          >
            {!loaded && (
              <span className="text-fg-subtle absolute inset-0 z-10 grid place-items-center">
                <Loader2 className="size-6 animate-spin" aria-hidden="true" />
                <span className="sr-only">Loading page {current}</span>
              </span>
            )}
            {/* biome-ignore lint/performance/noImgElement: signed per-buyer page URL */}
            <img
              key={`${current}-${zoomed}`}
              src={pageUrl(slug, current, zoomed, documentRole)}
              alt={`Page ${current} of ${title}`}
              onLoad={() => setLoaded(true)}
              className="h-full w-full object-contain"
              draggable={false}
            />
          </div>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => go(current - 1)}
              disabled={current <= 1}
              className="text-on-navy inline-flex h-11 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold disabled:opacity-40"
            >
              <ChevronLeft className="size-4" aria-hidden="true" /> Previous
            </button>
            <button
              type="button"
              onClick={() => go(current + 1)}
              disabled={current >= last}
              className="text-navy-900 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold disabled:opacity-40"
            >
              Next <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="bg-navy-800 mt-8 flex w-full max-w-4xl flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 p-4">
            <div>
              <p className="font-semibold">Reading with your membership</p>
              <p className="text-on-navy-muted text-sm">
                Own it to download, print and get the answer sheet.
              </p>
            </div>
            <Link
              href={`/products/${slug}`}
              className="text-navy-900 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold"
            >
              View product
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
