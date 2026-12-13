'use client';

/**
 * track-gallery.tsx
 * The six track cards, each with its own small 3D scene.
 * Called by: the home page.
 *
 * This component exists to keep three.js OUT of the page for most of the
 * visit. The library is roughly 150 KB gzipped - more than everything
 * else on the home page put together - and the track grid sits well below
 * the fold. Downloading it during the first paint would make the page
 * slower to become usable in exchange for decoration nobody has scrolled
 * to yet.
 *
 * So four separate gates have to open before any WebGL happens:
 *
 *   1. The browser must support WebGL at all.
 *   2. The visitor must not have asked for reduced motion... or rather,
 *      if they have, the scene still loads but holds still (see below).
 *   3. The grid must have scrolled near the viewport.
 *   4. Only then is the three.js chunk fetched, by `next/dynamic`.
 *
 * Until then - and forever, on a device without WebGL - the cards render
 * a flat CSS version that looks deliberate rather than broken. That is
 * the difference between a fallback and a failure.
 *
 * Note on `ssr: false`: this project's Next version requires that the
 * dynamic() call with `ssr: false` live inside a Client Component, not a
 * Server Component (see node_modules/next/dist/docs/01-app/02-guides/
 * lazy-loading.md). That is the reason this wrapper is a client file and
 * the home page itself stays a server component.
 */

import { cn } from 'cn';
import { ArrowRight } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { shapeForToken } from './track-shapes';

const TrackScene = dynamic(
  () => import('./track-scene').then((m) => m.TrackScene),
  {
    ssr: false,
    /* No spinner: the flat card underneath IS the loading state, and it
       is already on screen. A spinner here would be a flash of nothing
       replacing something perfectly presentable. */
    loading: () => null,
  },
);

export type GalleryTrack = {
  id: string;
  slug: string;
  name: string;
  colourToken: string;
  blurb?: string;
};

/*
 * Does this device do WebGL?
 *
 * Asked once, lazily, and the answer cached. Creating a context is not
 * free, and some browsers warn when many are made and dropped. The
 * try/catch matters: on a locked-down or software-rendering machine
 * `getContext` can throw rather than return null.
 */
let webglAnswer: boolean | undefined;
function supportsWebGL(): boolean {
  if (webglAnswer !== undefined) return webglAnswer;
  try {
    const canvas = document.createElement('canvas');
    webglAnswer = Boolean(
      canvas.getContext('webgl2') ?? canvas.getContext('webgl'),
    );
  } catch {
    webglAnswer = false;
  }
  return webglAnswer;
}

/*
 * Turn a CSS custom property into something three.js can read.
 *
 * `--isk-track-cloud` holds `light-dark(#1d4ed8, #60a5fa)`, and reading
 * the property directly can hand back that whole expression rather than
 * the colour in force. So instead a probe element's `color` is SET to the
 * variable and the COMPUTED colour read back: the browser does the
 * resolving, and always returns a plain `rgb(...)`.
 *
 * It re-runs when the theme changes, because the resolved value changes
 * with it - a scene whose colour was captured in light mode would stay
 * stubbornly dark-blue after a switch to dark mode.
 */
function useTokenColour(token: string): string {
  const [colour, setColour] = useState('rgb(96, 165, 250)');

  useEffect(() => {
    const probe = document.createElement('span');
    probe.style.color = `var(--isk-${token})`;
    probe.style.display = 'none';
    document.body.appendChild(probe);

    const read = () => {
      const value = getComputedStyle(probe).color;
      if (value) setColour(value);
    };
    read();

    /* The theme toggle writes a class or attribute on <html>; watching it
       is cheaper and more reliable than listening for a custom event
       that any future refactor could rename. */
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    });

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', read);

    return () => {
      observer.disconnect();
      media.removeEventListener('change', read);
      probe.remove();
    };
  }, [token]);

  return colour;
}

function TrackCard({
  track,
  enabled,
}: {
  track: GalleryTrack;
  enabled: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const colour = useTokenColour(track.colourToken);
  const shape = shapeForToken(track.colourToken);

  /*
   * The pointer is reported in the card's own coordinates, -1..1, so the
   * scene never needs to know where on the page it sits. getBoundingClient
   * Rect is read on the event rather than cached because the card moves
   * when the page scrolls.
   */
  const handleMove = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const r = event.currentTarget.getBoundingClientRect();
    setPointer({
      x: ((event.clientX - r.left) / r.width) * 2 - 1,
      y: ((event.clientY - r.top) / r.height) * 2 - 1,
    });
  }, []);

  const reset = useCallback(() => {
    setHovered(false);
    setPointer({ x: 0, y: 0 });
  }, []);

  return (
    <li>
      <Link
        href={`/shop?track=${track.slug}`}
        onPointerMove={handleMove}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={reset}
        /* Keyboard users get the hover treatment on focus too, otherwise
           the card is visibly less alive for them than for mouse users. */
        onFocus={() => setHovered(true)}
        onBlur={reset}
        className={cn(
          'group relative flex h-full flex-col overflow-hidden rounded-xl',
          'border-border-default bg-bg-raised border shadow-sm',
          'transition-all duration-500 ease-out',
          'hover:border-border-strong hover:-translate-y-1.5 hover:shadow-xl',
          'focus-visible:ring-accent focus-visible:ring-2 focus-visible:ring-offset-2',
        )}
      >
        {/* A wash in the track's colour, stronger on hover. */}
        <span
          aria-hidden="true"
          className="absolute inset-0 opacity-50 transition-opacity duration-500 group-hover:opacity-100"
          style={{
            background: `radial-gradient(120% 80% at 50% 0%, color-mix(in srgb, var(--isk-${track.colourToken}) 18%, transparent), transparent 70%)`,
          }}
        />

        {/* The stage. Fixed aspect so the grid stays even whether the
            scene has loaded or not - no layout shift when it arrives. */}
        <span className="relative block aspect-[16/11] w-full">
          {enabled ? (
            <TrackScene
              shape={shape}
              colour={colour}
              pointer={pointer}
              hovered={hovered}
              still={false}
            />
          ) : (
            <FlatShape token={track.colourToken} />
          )}
        </span>

        <span className="relative flex flex-col gap-1 px-6 pb-6">
          <span className="font-display text-fg text-xl font-bold">
            {track.name}
          </span>
          <span className="text-accent mt-2 inline-flex items-center gap-1.5 text-sm font-medium">
            Browse this track
            <ArrowRight
              className="size-4 transition-transform duration-300 group-hover:translate-x-1"
              aria-hidden="true"
            />
          </span>
        </span>
      </Link>
    </li>
  );
}

/*
 * The flat stand-in: concentric rings in the track's colour.
 *
 * This is shown before the 3D chunk arrives, on devices without WebGL,
 * and it is what a visitor sees if the download fails entirely. It is
 * built from two CSS gradients, so it costs nothing and cannot itself
 * fail.
 */
function FlatShape({ token }: { token: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-0"
      style={{
        background: `
          radial-gradient(circle at 50% 48%, color-mix(in srgb, var(--isk-${token}) 55%, transparent) 0 14%, transparent 14.5%),
          radial-gradient(circle at 50% 48%, transparent 0 22%, color-mix(in srgb, var(--isk-${token}) 30%, transparent) 22.5% 24%, transparent 24.5%),
          radial-gradient(circle at 50% 48%, transparent 0 33%, color-mix(in srgb, var(--isk-${token}) 18%, transparent) 33.5% 35%, transparent 35.5%)
        `,
      }}
    />
  );
}

export function TrackGallery({ tracks }: { tracks: GalleryTrack[] }) {
  const listRef = useRef<HTMLUListElement>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!supportsWebGL()) return;

    /*
     * Reduced motion is honoured by not starting the 3D at all here,
     * rather than by loading it and freezing it. A still render of these
     * scenes is almost indistinguishable from the flat fallback, so
     * downloading 150 KB to produce it would be waste dressed up as
     * inclusivity.
     */
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const node = listRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setEnabled(true);
          observer.disconnect();
        }
      },
      /* Start fetching slightly before the grid is reached, so the scenes
         are ready as it arrives rather than popping in afterwards. */
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <ul
      ref={listRef}
      className="grid list-none grid-cols-1 gap-5 p-0 sm:grid-cols-2 lg:grid-cols-3"
    >
      {tracks.map((track) => (
        <TrackCard key={track.id} track={track} enabled={enabled} />
      ))}
    </ul>
  );
}
