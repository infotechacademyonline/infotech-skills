/**
 * track-shapes.ts
 * Which 3D scene belongs to which track.
 * Called by: track-gallery.tsx (to choose one) and track-scene.tsx (for the type).
 *
 * This is a plain module with no React and no three.js in it, for the same
 * reason entitlements' access.ts is separate from its repository: the
 * mapping is a rule, and a rule you can test without a browser, a canvas
 * or a GPU is a rule that actually gets tested.
 *
 * The accompanying test asserts that EVERY seeded track has an entry
 * here. Without that, adding a seventh track would silently fall through
 * to the default shape - a bug nobody would notice until someone asked
 * why two cards look the same.
 */

/** The six scenes drawn in track-scene.tsx. */
export type TrackShape =
  | 'shield'
  | 'containers'
  | 'bars'
  | 'knot'
  | 'nodes'
  | 'steps';

/**
 * Keyed by the track's `colourToken` rather than its slug.
 *
 * The slug is a URL and URLs get renamed for marketing reasons; the
 * colour token is already the thing that says "this is the cybersecurity
 * identity", so hanging the artwork off it keeps the two in step.
 */
export const SHAPE_BY_TOKEN: Record<string, TrackShape> = {
  'track-cybersecurity': 'shield',
  'track-cloud': 'containers',
  'track-data': 'bars',
  'track-programming': 'knot',
  'track-networking': 'nodes',
  'track-career': 'steps',
};

/**
 * The shape for a token, falling back to the knot for an unknown one.
 *
 * `Object.hasOwn`, not a bare lookup with `??`. Every plain object
 * inherits from Object.prototype, so `SHAPE_BY_TOKEN['toString']` is not
 * undefined - it is a FUNCTION - and `?? 'knot'` therefore never fires.
 * The function would then be handed to three.js as a shape name.
 *
 * It needs a hostile-looking token to go wrong, which is why it survived
 * review and was caught by a test instead. The same trap is guarded the
 * same way in the entitlements access check.
 */
export function shapeForToken(token: string): TrackShape {
  return Object.hasOwn(SHAPE_BY_TOKEN, token)
    ? (SHAPE_BY_TOKEN[token] as TrackShape)
    : 'knot';
}
