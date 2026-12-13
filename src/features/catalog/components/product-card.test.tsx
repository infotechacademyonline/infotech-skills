/**
 * product-card.test.tsx
 * Tests for the card that represents one product in the shop grid.
 *
 * What these tests are FOR
 * ------------------------
 * product-card.tsx opens with a long comment explaining a deliberate
 * accessibility decision: the whole card is clickable, but only the TITLE
 * is a link, stretched over the card with an absolutely positioned
 * ::after. The comment explains why the two obvious alternatives are
 * wrong - a div with onClick is unreachable by keyboard, and wrapping
 * everything in one <a> makes a screen reader announce "link,
 * Cybersecurity, Beginner, $29.00, Cloud Security Workbook".
 *
 * A comment cannot stop someone making a chip a link six months from now.
 * A test can. So the central assertion here is the ODD-LOOKING one:
 * exactly one link in the card, named exactly the title.
 *
 * Note what is NOT tested: colours, spacing, shadows, the hover lift.
 * Those change whenever the design changes, and a test that breaks on
 * every design change teaches people to delete tests. These tests are
 * about BEHAVIOUR and what gets announced.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ShopProduct } from '../server/catalog.service';
import { ProductCard } from './product-card';

/**
 * A builder, not a shared constant.
 *
 * Every test gets its own object, so one test cannot mutate the fixture
 * another depends on - the classic source of a suite that passes alone and
 * fails when run together. The overrides parameter keeps each test short
 * while letting it state ONLY the field it cares about, which is also how
 * the test documents itself.
 */
function makeProduct(overrides: Partial<ShopProduct> = {}): ShopProduct {
  return {
    slug: 'cloud-security',
    title: 'Cloud Security Workbook',
    subtitle: 'Harden a cloud account end to end',
    level: 'intermediate',
    type: 'pdf',
    isFree: false,
    membersIncluded: false,
    price: { amountCents: 2900, currency: 'USD' },
    priceLabel: '$29.00',
    tracks: [
      {
        id: 't1',
        slug: 'cybersecurity',
        name: 'Cybersecurity',
        icon: 'shield',
        colourToken: 'accent-cyber',
      },
    ],
    ...overrides,
  };
}

describe('ProductCard', () => {
  it('links the title to that product', () => {
    render(<ProductCard product={makeProduct()} />);

    const link = screen.getByRole('link', { name: 'Cloud Security Workbook' });
    expect(link).toHaveAttribute('href', '/products/cloud-security');
  });

  /*
   * The badge marks the exception, not the rule.
   *
   * Two tests, because they fail for different reasons: the first catches a
   * badge that never renders, the second catches one that renders on
   * everything - and a shop where every card is stamped "Workbook" is the
   * exact look we were asked to get rid of.
   */
  it('says so on the card when a product is not a workbook', () => {
    render(<ProductCard product={makeProduct({ type: 'video_course' })} />);

    expect(screen.getByText('Video course')).toBeInTheDocument();
  });

  it('puts no type badge on an ordinary workbook', () => {
    render(<ProductCard product={makeProduct({ type: 'pdf' })} />);

    expect(screen.queryByText('Workbook')).not.toBeInTheDocument();
  });

  /*
   * A type added to the database tomorrow must not render as a blank chip.
   * Falling back to the raw enum value is ugly on purpose: visible, and
   * obviously a thing someone forgot to label.
   */
  it('falls back to the raw value for a type it has no label for', () => {
    render(<ProductCard product={makeProduct({ type: 'audio_series' })} />);

    expect(screen.getByText('audio_series')).toBeInTheDocument();
  });

  /*
   * The reason this file exists. Two assertions, because they fail for
   * different reasons and the failure should say which.
   */
  it('exposes exactly ONE link, so the card is a single tab stop', () => {
    render(<ProductCard product={makeProduct()} />);

    // Two links means someone made a chip or the price clickable, and
    // keyboard users now Tab through the card three times to pass it.
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('announces the link as the title alone, not the whole card', () => {
    render(
      <ProductCard
        product={makeProduct({
          tracks: [
            {
              id: 't1',
              slug: 'cybersecurity',
              name: 'Cybersecurity',
              icon: 'shield',
              colourToken: 'accent-cyber',
            },
            {
              id: 't2',
              slug: 'cloud-devops',
              name: 'Cloud & DevOps',
              icon: 'cloud',
              colourToken: 'accent-cloud',
            },
          ],
        })}
      />,
    );

    const link = screen.getByRole('link');

    /*
     * The accessible NAME is what a screen reader reads out when focus
     * lands on the link. If someone wraps the card in the <a>, this
     * becomes "Cybersecurity Cloud & DevOps $29.00 Cloud Security
     * Workbook Intermediate" and this assertion catches it - while
     * getByRole('link') alone would still pass.
     */
    expect(link).toHaveAccessibleName('Cloud Security Workbook');
  });

  it('shows both track chips as text, without linking them', () => {
    render(
      <ProductCard
        product={makeProduct({
          tracks: [
            {
              id: 't1',
              slug: 'cybersecurity',
              name: 'Cybersecurity',
              icon: 'shield',
              colourToken: 'accent-cyber',
            },
            {
              id: 't2',
              slug: 'cloud-devops',
              name: 'Cloud & DevOps',
              icon: 'cloud',
              colourToken: 'accent-cloud',
            },
          ],
        })}
      />,
    );

    expect(screen.getByText('Cybersecurity')).toBeVisible();
    expect(screen.getByText('Cloud & DevOps')).toBeVisible();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('turns the stored level into words a shopper reads', () => {
    render(<ProductCard product={makeProduct({ level: 'all_levels' })} />);

    // 'all_levels' is a database enum value. Showing it raw is a bug that
    // reaches production easily, because it looks fine to the person who
    // wrote the migration.
    expect(screen.getByText('All levels')).toBeVisible();
    expect(screen.queryByText('all_levels')).not.toBeInTheDocument();
  });

  it('falls back to the raw level if the database grows a new one', () => {
    render(<ProductCard product={makeProduct({ level: 'expert' })} />);

    // Better a slightly ugly label than a blank space where the level
    // should be. LEVEL_LABELS cannot know about a value added later.
    expect(screen.getByText('expert')).toBeVisible();
  });

  it('marks a free workbook as free, in both places', () => {
    render(
      <ProductCard
        product={makeProduct({ isFree: true, price: null, priceLabel: 'Free' })}
      />,
    );

    /*
     * TWO, deliberately asserted as two.
     *
     * The first draft of this test used getByText('Free') and failed with
     * "found multiple elements" - which was the test being vague, not the
     * component being wrong. A free workbook says "Free" in the badge on
     * the cover AND as its price in the footer, because those answer
     * different questions: the badge catches the eye while scanning the
     * grid, the price sits where a shopper looks for a price.
     *
     * Pinning the count means that if someone later removes one of them,
     * this test says so rather than quietly passing on the other.
     */
    expect(screen.getAllByText('Free')).toHaveLength(2);
  });

  it('does not put a Free badge on a paid workbook', () => {
    render(<ProductCard product={makeProduct()} />);

    expect(screen.queryByText('Free')).not.toBeInTheDocument();
    expect(screen.getByText('$29.00')).toBeVisible();
  });

  it('omits the subtitle line entirely when there is none', () => {
    const { container } = render(
      <ProductCard product={makeProduct({ subtitle: null })} />,
    );

    // Not "renders an empty paragraph": an empty <p> still takes vertical
    // space in the card and makes one card in a row taller than the rest.
    const article = within(container).getByRole('article');
    expect(article).not.toHaveTextContent('Harden a cloud account');
    expect(container.querySelectorAll('p')).toHaveLength(0);
  });
});
