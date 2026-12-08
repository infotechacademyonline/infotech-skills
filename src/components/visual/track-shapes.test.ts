/**
 * track-shapes.test.ts
 * Guards the one thing about the 3D gallery that can break silently.
 *
 * Everything else in that feature announces its own failure: a scene that
 * will not compile throws, a chunk that will not load leaves the flat
 * fallback on screen. But a track with no shape mapped just quietly draws
 * the default, and the only symptom is two cards that look alike - which
 * reads as a design choice, not a bug.
 */

import { describe, expect, it } from 'vitest';
import { TRACKS } from '@/db/seed-data';
import { SHAPE_BY_TOKEN, shapeForToken } from './track-shapes';

describe('every track has its own 3D scene', () => {
  it.each(TRACKS.map((t) => [t.name, t.colourToken] as const))(
    '%s has a shape of its own',
    (_name, token) => {
      expect(SHAPE_BY_TOKEN[token]).toBeDefined();
    },
  );

  /*
   * Distinctness matters as much as presence. Two tracks mapped to the
   * same shape would pass the test above while leaving the gallery
   * looking duplicated.
   */
  it('gives no two tracks the same shape', () => {
    const shapes = TRACKS.map((t) => shapeForToken(t.colourToken));
    expect(new Set(shapes).size).toBe(TRACKS.length);
  });

  /*
   * The mapping should not outlive the tracks either: an entry left
   * behind after a track is removed is dead code that still looks live.
   */
  it('maps nothing that is not a real track', () => {
    const seeded = new Set(TRACKS.map((t) => t.colourToken));
    for (const token of Object.keys(SHAPE_BY_TOKEN)) {
      expect(seeded.has(token)).toBe(true);
    }
  });
});

describe('shapeForToken', () => {
  it('falls back to the knot for a token it does not know', () => {
    expect(shapeForToken('track-does-not-exist')).toBe('knot');
  });

  it('does not read inherited object properties', () => {
    /* `SHAPE_BY_TOKEN['toString']` would be a function on a plain object
       lookup that used `in` or unguarded access. The fallback must win. */
    expect(shapeForToken('toString')).toBe('knot');
    expect(shapeForToken('constructor')).toBe('knot');
  });
});
