/**
 * product-cover.test.tsx
 * Tests for the generated cover artwork.
 *
 * Why this file exists
 * --------------------
 * This component printed the literal word WORKBOOK on every cover it drew.
 * That was true for as long as the shop only sold workbooks, and it became
 * a lie the moment it sold anything else — a video course whose artwork
 * calls it a book, on the shop's own grid.
 *
 * Nothing failed. Nothing could: the word was a constant in a string of
 * SVG, so there was no code path to get wrong. It took looking at a real
 * page in a real browser to see it.
 *
 * These tests exist so the second format does not have to be found by eye.
 *
 * Deliberately not tested: the gradient, the geometry, the initials'
 * placement. Those are design and will change. What must not change is
 * that the cover describes the thing it is covering.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProductCover } from './product-cover';

describe('ProductCover', () => {
  it('names a video course as a video course, not a workbook', () => {
    render(
      <ProductCover
        slug="azure-deployment-lab"
        title="Azure Deployment Lab"
        type="video_course"
      />,
    );

    expect(screen.getByText('VIDEO COURSE')).toBeInTheDocument();
    expect(screen.queryByText('WORKBOOK')).not.toBeInTheDocument();
  });

  it('still says WORKBOOK for a pdf, which is what one is', () => {
    render(
      <ProductCover slug="cloud-security" title="Cloud Security" type="pdf" />,
    );

    expect(screen.getByText('WORKBOOK')).toBeInTheDocument();
  });

  /*
   * An unlabelled type must not print an empty caption. Showing the raw
   * enum is ugly on purpose - a blank space looks like a design choice,
   * where "AUDIO_SERIES" looks like the job someone left half done.
   */
  it('shows the raw type when nobody has written a label for it', () => {
    render(<ProductCover slug="x" title="Something New" type="audio_series" />);

    expect(screen.getByText('AUDIO_SERIES')).toBeInTheDocument();
  });

  /*
   * The cover is decorative: the title sits beside it as real text. If it
   * ever starts announcing itself, a screen reader reads every product
   * name twice down the grid.
   */
  it('does not repeat the title to a screen reader', () => {
    render(
      <ProductCover slug="cloud-security" title="Cloud Security" type="pdf" />,
    );

    expect(screen.queryByText('Cloud Security')).not.toBeInTheDocument();
  });
});
