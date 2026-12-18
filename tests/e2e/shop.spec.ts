/**
 * shop.spec.ts
 * The first end-to-end tests: a shopper finding a product.
 *
 * Every test here follows a JOURNEY rather than checking a detail. The
 * detail-level checks live in Vitest, which runs them in milliseconds; what
 * cannot be checked there is whether the pieces connect - whether a link on
 * one page produces the right query on the next, whether a filter actually
 * reaches the database.
 *
 * On locators: these use getByRole with a name, the same way an assistive
 * technology finds things. A CSS selector like `.card > a:first-child`
 * would also work and would break the next time someone touches the
 * markup, while telling you nothing about whether a human could have found
 * the link.
 *
 * No sleeps anywhere. Playwright's assertions retry until they pass or time
 * out, so `await expect(x).toBeVisible()` already waits for the page to
 * settle. A `waitForTimeout` is how a suite becomes slow and flaky at once:
 * too short on a loaded CI runner, too long on every passing run.
 */
import { expect, test } from '@playwright/test';

test.describe('the shop', () => {
  test('shows the catalogue and says how many products there are', async ({
    page,
  }) => {
    await page.goto('/shop');

    await expect(
      page.getByRole('heading', { name: 'Find the next thing you can use' }),
    ).toBeVisible();

    // The seed holds 19 published products. Asserting on real data from a
    // real query is the whole point of this layer - a mocked response
    // would prove only that the mock was returned.
    await expect(page.getByText(/19 products/)).toBeVisible();
  });

  test('filters by track, and the URL says so', async ({ page }) => {
    await page.goto('/shop');

    await page.getByRole('link', { name: 'Cybersecurity' }).first().click();

    /*
     * The URL matters as much as the page. Filters are links, not client
     * state, precisely so that this URL can be bookmarked, shared and
     * indexed. If someone "improves" the filters into React state, the
     * page would still look right and this assertion would fail - which
     * is exactly the warning that is wanted.
     */
    await expect(page).toHaveURL(/track=cybersecurity/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cybersecurity' }),
    ).toBeVisible();
  });

  test('searching narrows the results', async ({ page }) => {
    await page.goto('/shop');

    await page
      .getByRole('searchbox', { name: 'Search the catalogue' })
      .fill('cloud');
    await page.getByRole('button', { name: 'Search' }).click();

    // A plain GET form: the browser builds the query string itself.
    await expect(page).toHaveURL(/q=cloud/);
    await expect(page.getByText(/matching/)).toBeVisible();
  });

  test('a search with no matches explains itself and offers a way out', async ({
    page,
  }) => {
    await page.goto('/shop?q=zzzznotathing');

    await expect(
      page.getByRole('heading', { name: /Nothing matches/ }),
    ).toBeVisible();

    // The empty state's job is not to say "no results" but to get the
    // shopper moving again.
    await page.getByRole('link', { name: 'Browse everything' }).click();
    await expect(page).toHaveURL(/\/shop$/);
    await expect(page.getByText(/19 products/)).toBeVisible();
  });

  test('an unknown track is a real 404, not an empty grid', async ({
    page,
  }) => {
    const response = await page.goto('/shop?track=not-a-real-track');

    /*
     * Checking the STATUS CODE, which a user never sees and a crawler
     * always does. Showing "no results" with a 200 would tell Google the
     * page exists and is simply empty.
     */
    expect(response?.status()).toBe(404);
  });
});

test.describe('a product page', () => {
  test('is reachable from the shop and shows what is being sold', async ({
    page,
  }) => {
    await page.goto('/shop');

    const card = page.getByRole('link', { name: 'Cloud Security Workbook' });
    await card.click();

    await expect(page).toHaveURL('/products/cloud-security');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cloud Security Workbook' }),
    ).toBeVisible();

    /*
     * The facts a shopper needs before buying, read from the buy panel
     * rather than the whole page. The page now ends with "You might
     * also like", and other workbooks share this one's price, so an
     * unscoped look for $29.00 matches three times over and Playwright
     * rightly refuses to pick one. Scoping says which price this test
     * is actually about: the one next to the buy button.
     */
    const buyPanel = page.getByRole('complementary');

    await expect(page.getByText('Playbook', { exact: true })).toBeVisible();
    await expect(buyPanel.getByText('$29.00')).toBeVisible();
  });

  /*
   * A test of the buy panel used to live here, asserting that the button
   * was disabled because "Payments are not live yet". Step 3.2 built
   * checkout, so that copy is gone and the panel now has three states
   * rather than one.
   *
   * Its replacement is checkout.spec.ts, which covers all three - paid,
   * free, and a server with no key - plus the pages Stripe returns to. It
   * was moved rather than updated so that one behaviour has one owner: the
   * shop spec is about FINDING a workbook, and the buy panel belongs to
   * the checkout feature.
   */

  test('an unknown slug is a 404', async ({ page }) => {
    const response = await page.goto('/products/definitely-not-a-product');
    expect(response?.status()).toBe(404);
  });
});
