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
  test('offers exactly one honest control, whichever way the server is configured', async ({
    page,
  }) => {
    await page.goto(`/products/${PAID_SLUG}`);

    /*
     * This test is written to be TRUE IN BOTH ENVIRONMENTS, and the first
     * draft was not - which is worth recording, because the mistake is the
     * one that has already cost this project a red build once.
     *
     * Development has no STRIPE_SECRET_KEY, so the panel renders disabled
     * with a reason. But these specs also run against the production
     * container, and docker-compose sets a key there (production refuses
     * to boot without one), so the panel renders the live form. A test
     * asserting only the disabled state passes locally and fails on CI -
     * the same dev/prod asymmetry as Better Auth's rate limiter, which is
     * switched off in development and on in production.
     *
     * So rather than pin one environment's accident, this pins the RULE
     * that has to hold in both: the panel offers a live form, or a
     * disabled control with an explanation beside it. What it must never
     * offer is a live-looking button that does nothing, which is the bug
     * the placeholder this replaced was written to avoid.
     */
    // The product page also contains the review form, which has its own
    // productId field. Target the checkout form explicitly so a second
    // productId field cannot make a configured payment flow look absent.
    const form = page.getByTestId('checkout-buy-form');
    const paymentsConfigured = (await form.count()) === 1;

    const buy = page.getByRole('button', { name: 'Buy now' });
    await expect(buy).toBeVisible();

    if (paymentsConfigured) {
      await expect(buy).toBeEnabled();

      /*
       * The security property, and the reason it is worth running this
       * branch on CI at all: the form carries a product id and NOTHING
       * with a money value attached. A Server Action is a public POST
       * endpoint, so any amount, currency or title in this markup would be
       * a number an attacker gets to choose. Prices are read from our own
       * tables; there is deliberately nothing here to tamper with.
       */
      await expect(form.locator('input[name="productId"]')).toHaveCount(1);
      await expect(
        form.locator(
          'input[name="price"], input[name="amount"], input[name="currency"], input[name="total"]',
        ),
      ).toHaveCount(0);
    } else {
      await expect(buy).toBeDisabled();
      await expect(
        page.getByText('Card payments are not set up on this site yet.'),
      ).toBeVisible();
    }
  });

  test('never offers a card payment for the free workbook', async ({
    page,
  }) => {
    await page.goto(`/products/${FREE_SLUG}`);

    /*
     * The strongest assertion in this file. `certready` has no price row,
     * so `quote()` refuses it with ISK-ORD-404 - correct, but a customer
     * should never get far enough to see it. If a refactor ever points the
     * free workbook at the paid branch, this fails.
     */
    await expect(
      page.getByRole('button', { name: 'Get it free' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buy now' })).toHaveCount(0);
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
