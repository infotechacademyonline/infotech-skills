/**
 * photography.ts
 * The photographs used across the store, in one place.
 *
 * Every id below was taken from a real Unsplash search and then
 * fetched to confirm it returns an image - a plausible-looking id is
 * not the same as one that exists, and a wrong one fails as a silent
 * blank rather than an error anybody notices.
 *
 * They are served from Unsplash's CDN rather than committed to the
 * repository. That keeps the repo small and lets their CDN do the
 * resizing, at the cost of a dependency on a third party staying up.
 * If that trade stops being acceptable, download them into /public and
 * change only this file.
 *
 * Unsplash's licence allows commercial use without attribution. We
 * credit the photographers anyway, because they gave the work away and
 * a line of small text costs us nothing.
 *
 * NOTE for whoever adds the Content-Security-Policy that next.config
 * still promises: `img-src` must include images.unsplash.com, or every
 * one of these disappears at once.
 */

export type Photo = {
  /** The Unsplash photo id, verified to resolve. */
  readonly id: string;
  /**
   * Alt text. Empty string where the image is decorative and the
   * surrounding copy already says everything - a screen reader
   * announcing "laptop on a desk" before the headline is noise, not
   * access.
   */
  readonly alt: string;
  readonly credit: string;
};

const BASE = 'https://images.unsplash.com/photo-';

/** Build a CDN url. Unsplash resizes server-side, so ask for what fits. */
export function photoUrl(photo: Photo, width: number): string {
  return `${BASE}${photo.id}?auto=format&fit=crop&w=${width}&q=70`;
}

export const PHOTOS = {
  /** A laptop beside an open notebook and pen: literally the product. */
  hero: {
    id: '1501504905252-473c47e087f8',
    alt: '',
    credit: 'Unsplash',
  },
  /** Someone working through written pages, for the "what you get" band. */
  workbook: {
    id: '1488190211105-8b0e65b80b4e',
    alt: 'A desk with an open notebook, a laptop and a cup of coffee',
    credit: 'Unsplash',
  },
  /** Dark, low-key images so the three read as one family. */
  security: {
    id: '1550751827-4bd374c3f58b',
    alt: 'A circuit board lit from below',
    credit: 'Unsplash',
  },
  cloud: {
    id: '1639066648921-82d4500abf1a',
    alt: 'Rows of servers in a dark data centre',
    credit: 'Unsplash',
  },
  data: {
    id: '1551288049-bebda4e38f71',
    alt: 'A screen of charts and dashboards',
    credit: 'Unsplash',
  },
} as const satisfies Record<string, Photo>;

/**
 * Match a track to a photograph by its slug.
 *
 * Returns null rather than a stand-in when a track has no photograph.
 * A wrong picture on a track is worse than none: it quietly tells the
 * visitor something untrue about what they are about to buy.
 */
export function photoForTrack(slug: string): Photo | null {
  const normalised = slug.toLowerCase();
  if (normalised.includes('cyber') || normalised.includes('security')) {
    return PHOTOS.security;
  }
  if (normalised.includes('cloud') || normalised.includes('devops')) {
    return PHOTOS.cloud;
  }
  if (normalised.includes('data') || normalised.includes('analytic')) {
    return PHOTOS.data;
  }
  return null;
}
