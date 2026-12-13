/**
 * photography.test.ts
 * Matching a track to a photograph, and refusing to guess.
 */
import { describe, expect, it } from 'vitest';
import { PHOTOS, photoForTrack, photoUrl } from './photography';

describe('choosing a photograph for a track', () => {
  it('matches the three tracks that have one', () => {
    expect(photoForTrack('cybersecurity')).toBe(PHOTOS.security);
    expect(photoForTrack('cloud-devops')).toBe(PHOTOS.cloud);
    expect(photoForTrack('data-analytics')).toBe(PHOTOS.data);
  });

  it('does not care how the slug was capitalised', () => {
    expect(photoForTrack('Cloud-DevOps')).toBe(PHOTOS.cloud);
  });

  it('returns NOTHING for a track with no photograph', () => {
    /*
     * The tempting alternative is a default image so no header ever
     * looks bare. That would put a data-centre photo on a careers
     * workbook and quietly tell the visitor something untrue about
     * what they are about to pay for. An empty header is honest.
     */
    expect(photoForTrack('career')).toBeNull();
    expect(photoForTrack('networking-support')).toBeNull();
    expect(photoForTrack('programming-ai')).toBeNull();
  });
});

describe('building a CDN url', () => {
  it('asks the CDN for the width it will actually be shown at', () => {
    const url = photoUrl(PHOTOS.hero, 1200);

    /* Shipping a 4000px original to a 400px slot is the single most
       common way an image-heavy page becomes slow. */
    expect(url).toContain('w=1200');
    expect(url).toContain(PHOTOS.hero.id);
  });

  it('lets the CDN pick a modern format', () => {
    expect(photoUrl(PHOTOS.hero, 800)).toContain('auto=format');
  });
});

describe('every photograph', () => {
  it('has an id of the shape Unsplash actually issues', () => {
    /*
     * A typo here fails as a blank space, not an error, so the shape
     * is worth asserting even though it cannot prove the id exists.
     *
     * The prefix is a timestamp and Unsplash issues BOTH widths - ten
     * digits for the older seconds-based ids, thirteen for the newer
     * millisecond ones. Asserting thirteen looked right and failed on
     * two of the five real ids in this file.
     */
    for (const [name, photo] of Object.entries(PHOTOS)) {
      expect(photo.id, name).toMatch(/^\d{10,13}-[0-9a-f]{12}$/);
    }
  });

  it('has alt text, or is explicitly marked decorative', () => {
    for (const [name, photo] of Object.entries(PHOTOS)) {
      expect(typeof photo.alt, name).toBe('string');
    }
  });
});
