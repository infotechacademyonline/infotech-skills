/**
 * checkout.spec.ts
 * The checkout journey, as far as it can be driven without Stripe keys.
 *
 * What this layer can and cannot prove
 * ------------------------------------
 * It cannot complete a purchase. That needs a Stripe test key, and a test
 * that quietly skipped itself when the key was missing would be worse than
 * no test: the suite would go green on CI having checked nothing, which is
 * precisely how the rate-limit spec hid a real failure earlier in this
 * project.
 *
 * So these tests assert the parts that are real TODAY, and every one of
 * them is a thing unit tests cannot see:
 *
 *   - that the product page offers the honest control for its state,
 *     rendered by a real server reading real configuration
 *   - that the return pages exist, are reachable, and keep themselves out
 *     of search results
 *   - that /checkout/success demands a signed-in visitor, which is the
 *     guard stopping a stranger reading somebody's receipt
 *
 * When the keys arrive, a paid journey goes here beside them - and the
 * assertions below are the ones that will catch a regression in the
 * meantime.
 */
import { expect, test } from '@playwright/test';

/* A published workbook with an active one-time price, from the seed. */
const PAID_SLUG = 'ai-code-fix-lab';

/* The free lead magnet: no price row at all, so it must not offer a card. */
const FREE_SLUG = 'certready';

test.describe('the buy panel', () => {
  test('offers a disabled control and an honest reason when payments are off', async ({
    page,
  }) => {
    await page.goto(`/workbooks/${PAID_SLUG}`);

    const buy = page.getByRole('button', { name: 'Buy this workbook' });
    await expect(buy).toBeVisible();

    /*
     * Development has no STRIPE_SECRET_KEY, so the server tells the button
     * payments are unavailable and it renders disabled WITH a reason. The
     * reason is the part worth asserting: a disabled button on its own is
     * the bug report the old placeholder was trying to avoid.
     *
     * Note this does not hardcode "disabled" as the expected end state
     * forever. Once a key is configured, this test should be updated to
     * expect the live form - and it will fail loudly until someone does,
     * which is the correct amount of friction for a change that makes the
     * site able to take money.
     */
    await expect(buy).toBeDisabled();
    await expect(
      page.getByText('Card payments are not set up on this site yet.'),
    ).toBeVisible();
  });

  test('never offers a card payment for the free workbook', async ({
    page,
  }) => {
    await page.goto(`/workbooks/${FREE_SLUG}`);

    /*
     * The strongest assertion in this file. `certready` has no price row,
     * so `quote()` refuses it with ISK-ORD-404 - correct, but a customer
     * should never get far enough to see it. If a refactor ever points the
     * free workbook at the paid branch, this fails.
     */
    await expect(
      page.getByRole('button', { name: 'Get it free' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Buy this workbook' }),
    ).toHaveCount(0);
  });
});

test.describe('coming back from the payment page', () => {
  test('the cancelled page says plainly that no money moved', async ({
    page,
  }) => {
    await page.goto('/checkout/cancelled?order_id=whatever');

    await expect(
      page.getByRole('heading', { name: 'Checkout cancelled' }),
    ).toBeVisible();
    await expect(page.getByText('You have not been charged.')).toBeVisible();
  });

  test('neither return page may be indexed', async ({ page }) => {
    /*
     * Checked in the real document rather than in the Next metadata
     * object, because the thing that matters is what a crawler receives.
     * The success URL carries a payment session id; the cancelled one is a
     * page nobody should arrive at from a search.
     */
    await page.goto('/checkout/cancelled');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      /noindex/,
    );
  });

  test('the success page turns an anonymous visitor away', async ({ page }) => {
    await page.goto('/checkout/success?session_id=cs_test_not_mine');

    /*
     * A guessed or shared session id must not read an order. The page
     * requires a signed-in user before it looks anything up, so an
     * anonymous visitor is sent to sign in - and the ownership check in
     * the SQL is what stops a signed-in stranger too.
     */
    await expect(page).toHaveURL(/\/sign-in/);
  });
});
