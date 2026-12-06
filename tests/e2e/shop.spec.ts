/**
 * shop.spec.ts
 * The first end-to-end tests: a shopper finding a workbook.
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
  test('shows the catalogue and says how many workbooks there are', async ({
    page,
  }) => {
    await page.goto('/shop');

    await expect(
      page.getByRole('heading', { name: 'Every workbook, one shelf' }),
    ).toBeVisible();

    // The seed holds 19 published workbooks. Asserting on real data from a
    // real query is the whole point of this layer - a mocked response
    // would prove only that the mock was returned.
    await expect(page.getByText(/19 workbooks/)).toBeVisible();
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
      .getByRole('searchbox', { name: 'Search workbooks' })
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
      page.getByRole('heading', { name: /No workbooks match/ }),
    ).toBeVisible();

    // The empty state's job is not to say "no results" but to get the
    // shopper moving again.
    await page.getByRole('link', { name: 'Browse all workbooks' }).click();
    await expect(page).toHaveURL(/\/shop$/);
    await expect(page.getByText(/19 workbooks/)).toBeVisible();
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

test.describe('a workbook page', () => {
  test('is reachable from the shop and shows what is being sold', async ({
    page,
  }) => {
    await page.goto('/shop');

    const card = page.getByRole('link', { name: 'Cloud Security Workbook' });
    await card.click();

    await expect(page).toHaveURL('/workbooks/cloud-security');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cloud Security Workbook' }),
    ).toBeVisible();

    // The facts a shopper needs before buying.
    await expect(page.getByText('Printable PDF')).toBeVisible();
    await expect(page.getByText('$29.00')).toBeVisible();
  });

  test('does not pretend checkout works yet', async ({ page }) => {
    await page.goto('/workbooks/cloud-security');

    const buy = page.getByRole('button', { name: 'Buy this workbook' });
    await expect(buy).toBeVisible();

    /*
     * Payments are phase 3. A live-looking button that silently does
     * nothing is worse than an honest disabled one, so the disabled state
     * and its explanation are both asserted - if someone enables the
     * button before Stripe exists, this fails.
     */
    await expect(buy).toBeDisabled();
    await expect(page.getByText(/Payments are not live yet/)).toBeVisible();
  });

  test('an unknown slug is a 404', async ({ page }) => {
    const response = await page.goto('/workbooks/definitely-not-a-workbook');
    expect(response?.status()).toBe(404);
  });
});
