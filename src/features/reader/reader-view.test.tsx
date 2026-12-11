/**
 * reader-view.test.tsx
 * Turning pages, with a keyboard, and not fetching more than we meant to.
 *
 * The component holds no secrets, so what is worth testing is what it
 * ASKS FOR: a reader that quietly requests pages nobody looked at bills
 * the store for watermarked copies of them, and one that cannot be
 * driven from a keyboard is not usable by everyone who bought it.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReaderView } from './reader-view';

const PAGES = Array.from({ length: 6 }, (_, index) => ({
  pageNumber: index + 1,
  widthPt: 595.28,
  heightPt: 841.89,
}));

/** Every URL the component asked a browser to fetch, prefetches included. */
let requested: string[] = [];

beforeEach(() => {
  requested = [];

  class FakeImage {
    set src(value: string) {
      requested.push(value);
    }
  }

  vi.stubGlobal('Image', FakeImage);
});

function open(pages = PAGES) {
  render(<ReaderView slug="trace" title="TRACE Workbook" pages={pages} />);
  return userEvent.setup();
}

const shown = () => screen.getByRole('img') as HTMLImageElement;

describe('reading a workbook', () => {
  it('opens on page one', () => {
    open();

    expect(screen.getByText('Page 1 of 6')).toBeInTheDocument();
    expect(shown().src).toContain('/api/reader/trace/pages/1?size=reading');
  });

  it('names the page in the alt text, for anyone who cannot see it', () => {
    open();

    expect(shown().alt).toBe('Page 1 of TRACE Workbook');
  });

  it('turns the page with the Next button', async () => {
    const user = open();

    await user.click(screen.getByRole('button', { name: /next/i }));

    expect(screen.getByText('Page 2 of 6')).toBeInTheDocument();
    expect(shown().src).toContain('/pages/2?size=reading');
  });

  it('turns the page with the arrow keys', async () => {
    const user = open();

    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByText('Page 3 of 6')).toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('Page 2 of 6')).toBeInTheDocument();
  });

  it('jumps to the ends with Home and End', async () => {
    const user = open();

    await user.keyboard('{End}');
    expect(screen.getByText('Page 6 of 6')).toBeInTheDocument();

    await user.keyboard('{Home}');
    expect(screen.getByText('Page 1 of 6')).toBeInTheDocument();
  });

  it('does not run off either end', async () => {
    const user = open();

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByText('Page 1 of 6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /previous/i })).toBeDisabled();

    await user.keyboard('{End}{ArrowRight}{ArrowRight}');
    expect(screen.getByText('Page 6 of 6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/i })).toBeDisabled();
  });

  it('leaves the keyboard alone while somebody is typing a page number', async () => {
    const user = open();

    const box = screen.getByRole('spinbutton');
    await user.click(box);
    await user.keyboard('{ArrowRight}');

    /*
     * The arrow belongs to whatever has focus. A reader that turns the
     * page while you are typing into it is unusable, and the same guard
     * is what stops Ctrl+F from flipping pages.
     */
    expect(screen.getByText('Page 1 of 6')).toBeInTheDocument();
  });

  it('asks for the bigger image only when zoomed', async () => {
    const user = open();

    await user.click(screen.getByRole('button', { name: /zoom in/i }));
    expect(shown().src).toContain('size=zoom');

    await user.click(screen.getByRole('button', { name: /fit to width/i }));
    expect(shown().src).toContain('size=reading');
  });
});

describe('what it fetches ahead', () => {
  it('warms the next two pages, and no more', () => {
    open();

    const ahead = requested.filter((url) => /\/pages\/\d+/.test(url));

    /*
     * Two, because every prefetch MAKES a watermarked copy and keeps it
     * in the bucket forever. Prefetching a whole workbook would bill for
     * pages nobody opened.
     */
    expect(ahead).toHaveLength(2);
    expect(ahead[0]).toContain('/pages/2?size=reading');
    expect(ahead[1]).toContain('/pages/3?size=reading');
  });

  it('does not warm past the last page', () => {
    open(PAGES.slice(0, 2));

    expect(requested.filter((url) => /\/pages\/\d+/.test(url))).toHaveLength(1);
  });

  it('does not ask for the same page twice', async () => {
    const user = open();

    await user.click(screen.getByRole('button', { name: /next/i }));
    await user.click(screen.getByRole('button', { name: /previous/i }));
    await user.click(screen.getByRole('button', { name: /next/i }));

    const pageThree = requested.filter((url) =>
      url.includes('/pages/3?size=reading'),
    );

    /* Each warm is a signed request that marks and stores a page. Asking
       again for one already warmed is paying twice for one copy. */
    expect(pageThree).toHaveLength(1);
  });
});
