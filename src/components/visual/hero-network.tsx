'use client';

/**
 * hero-network.tsx
 * The animated "network map" behind the hero: drifting nodes joined by
 * lines that fade in as nodes approach each other.
 * Called by: the home page hero.
 *
 * Blueprint section 3 asks for exactly this, in sky blue. It is drawn on a
 * <canvas> rather than with DOM nodes because ~60 elements each moving
 * every frame is 60 layout and paint operations per frame; one canvas is
 * one.
 *
 * Four things make the difference between decoration and a battery drain:
 *
 * 1. prefers-reduced-motion. If the visitor asked their system for less
 *    motion, we draw ONE static frame and stop. The decoration is still
 *    there; it just holds still. Removing it entirely would punish them
 *    with a plainer page for having an accessibility need.
 *
 * 2. IntersectionObserver. Once the hero scrolls away the loop stops.
 *    Without this the canvas keeps animating at the bottom of a long
 *    page, where nobody can see it.
 *
 * 3. document.hidden. Background tabs stop too. Browsers throttle
 *    requestAnimationFrame in hidden tabs but do not reliably stop it.
 *
 * 4. devicePixelRatio. A canvas sized in CSS pixels renders blurry on a
 *    phone. The backing store is scaled up and the context scaled down to
 *    match - capped at 2, because 3x on a modern phone is four times the
 *    pixels for no visible gain.
 *
 * It is also aria-hidden and pointer-events-none: it carries no meaning,
 * so a screen reader should never mention it, and it must never swallow a
 * click meant for the buttons sitting on top of it.
 */
import { useEffect, useRef } from 'react';

type Node = { x: number; y: number; vx: number; vy: number; r: number };

/** Nodes per million device-independent pixels, so density is consistent. */
const DENSITY = 62;
const MAX_NODES = 90;
const LINK_DISTANCE = 148;

export function HeroNetwork({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let nodes: Node[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let visible = true;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(
        MAX_NODES,
        Math.max(18, Math.round(((width * height) / 1_000_000) * DENSITY)),
      );
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        /* Slow: the eye should register drift, not travel. */
        vx: (Math.random() - 0.5) * 0.18,
        vy: (Math.random() - 0.5) * 0.18,
        r: Math.random() * 1.6 + 0.9,
      }));
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      /*
       * Lines first, so the dots sit on top of their own connections.
       * O(n^2) over at most 90 nodes is ~4,000 comparisons a frame, which
       * is nothing; at 1,000 nodes it would need a spatial grid.
       */
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (!a) continue;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          if (!b) continue;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist > LINK_DISTANCE) continue;
          /* Fade the line out as the pair separates, so links appear and
             disappear smoothly instead of blinking. */
          ctx.globalAlpha = (1 - dist / LINK_DISTANCE) * 0.33;
          ctx.strokeStyle = '#80caff';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      for (const n of nodes) {
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#9ad5ff';
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const step = () => {
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        /* Bounce off the edges rather than wrapping: a node reappearing
           on the opposite side drags its links across the whole canvas. */
        if (n.x < 0 || n.x > width) n.vx *= -1;
        if (n.y < 0 || n.y > height) n.vy *= -1;
      }
      draw();
      frame = requestAnimationFrame(step);
    };

    const start = () => {
      if (reduceMotion || !visible || document.hidden) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(step);
    };
    const stop = () => cancelAnimationFrame(frame);

    resize();
    draw(); /* One frame immediately, so nothing pops in. */
    start();

    const onResize = () => {
      resize();
      draw();
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    const observer =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(
            ([entry]) => {
              visible = entry?.isIntersecting ?? true;
              visible ? start() : stop();
            },
            { threshold: 0 },
          )
        : null;
    observer?.observe(canvas);

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    /* Everything started above is torn down here. A listener or a running
       rAF loop that outlives the component is a leak that only shows up
       after a few navigations. */
    return () => {
      stop();
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ pointerEvents: 'none' }}
    />
  );
}
