/**
 * download.spec.ts
 * The download route as an HTTP client meets it.
 *
 * The integration tests prove the bytes: a real entitlement, a real signed
 * URL, a checksum that matches. They run in Node, though, with the service
 * called directly - so what they cannot prove is the HTTP shell, and that
 * is what this file is for:
 *
 *   - a session cookie is read correctly inside a Route Handler, which is
 *     a different execution path from a Server Component;
 *   - an unauthenticated call is REFUSED rather than redirected to a login
 *     page, which would reach a fetch as 200 and a form;
 *   - a workbook somebody does not own is indistinguishable from one that
 *     does not exist;
 *   - nothing here is cacheable.
 *
 * The entitled case below is opt-in for CI/production: it uses a real
 * pre-provisioned customer and product rather than manufacturing access in
 * the browser test. Set E2E_ENTITLED_EMAIL and E2E_ENTITLED_PRODUCT_SLUG in
 * the deployment test environment to make that journey run.
 */
import { expect, type Page, test } from '@playwright/test';

const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

function uniqueEmail(label: string): string {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${label}-${unique}@example.test`;
}

async function magicLinkFor(page: Page, address: string): Promise<string> {
  const deadline = Date.now() + 15_000;

  while (Date.now() < deadline) {
    const search = await page.request.get(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
    );

    if (search.ok()) {
      const { messages } = (await search.json()) as {
        messages: { ID: string }[];
      };

      if (messages?.length) {
        const id = messages[0]?.ID;
        const message = await page.request.get(
          `${MAILPIT}/api/v1/message/${id}`,
        );
        const { Text } = (await message.json()) as { Text: string };
        const url = Text.match(/https?:\/\/\S+/)?.[0];
        if (url) return url;
      }
    }

    await page.waitForTimeout(400);
  }

  throw new Error(`No sign-in email arrived for ${address} within 15s.`);
}

async function signIn(page: Page, address: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Email me a link instead' }).click();
  await page.getByLabel('Email address').fill(address);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await page.goto(await magicLinkFor(page, address));
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** Any real slug, taken from the catalogue rather than hard-coded. */
async function aRealSlug(request: Page['request']): Promise<string> {
  const response = await request.get('/api/v1/products?perPage=1');

  expect(response.status()).toBe(200);

  const { data } = (await response.json()) as { data: { slug: string }[] };
  const slug = data[0]?.slug;

  expect(slug, 'the catalogue should not be empty').toBeTruthy();

  return slug as string;
}

test.describe('the download route', () => {
  test('serves a real entitled customer download', async ({ page }) => {
    const email = process.env.E2E_ENTITLED_EMAIL;
    const slug = process.env.E2E_ENTITLED_PRODUCT_SLUG;
    test.skip(
      !email || !slug,
      'Set E2E_ENTITLED_EMAIL and E2E_ENTITLED_PRODUCT_SLUG for the entitled-download check.',
    );

    await signIn(page, email as string);
    const response = await page.request.get(`/api/download/${slug as string}`, {
      maxRedirects: 0,
    });

    expect(response.status()).toBe(302);
    const location = response.headers().location;
    expect(location).toMatch(/^https?:\/\//);

    const file = await page.request.get(location as string);
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toMatch(
      /application\/(pdf|octet-stream)/,
    );
    expect((await file.body()).byteLength).toBeGreaterThan(100);
  });

  test('refuses a visitor who is not signed in', async ({ request }) => {
    const slug = await aRealSlug(request);

    const response = await request.get(`/api/download/${slug}`, {
      maxRedirects: 0,
    });

    /*
     * 401, and specifically NOT a redirect. A Route Handler that sent a
     * visitor to /sign-in would hand a fetch 200 and an HTML login form,
     * which every client reads as success.
     */
    expect(response.status()).toBe(401);
    expect(response.headers().location).toBeUndefined();
  });

  test('refuses a workbook a signed-in customer has not bought', async ({
    page,
  }) => {
    const slug = await aRealSlug(page.request);

    await signIn(page, uniqueEmail('download'));

    const response = await page.request.get(`/api/download/${slug}`, {
      maxRedirects: 0,
    });

    /*
     * 404, not 403. A 403 admits the workbook exists, which lets anybody
     * with a list of slugs sort it into real and fake by reading status
     * codes - and lets them probe what another customer owns one request
     * at a time.
     */
    expect(response.status()).toBe(404);

    /* And no link in the body, however it is worded. */
    expect(await response.text()).not.toMatch(/X-Amz-Signature|http/i);
  });

  test('answers the same for a workbook that does not exist', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail('download-missing'));

    const real = await page.request.get(
      `/api/download/${await aRealSlug(page.request)}`,
      { maxRedirects: 0 },
    );
    const invented = await page.request.get(
      '/api/download/no-such-workbook-at-all',
      { maxRedirects: 0 },
    );

    /*
     * THE assertion of this file. Same status, same body: there is nothing
     * in either answer to tell the two apart, which is what makes the
     * endpoint useless for enumeration.
     */
    expect(invented.status()).toBe(real.status());
    expect(await invented.text()).toBe(await real.text());
  });

  test('is never cacheable', async ({ page }) => {
    await signIn(page, uniqueEmail('download-cache'));

    const response = await page.request.get(
      `/api/download/${await aRealSlug(page.request)}`,
      { maxRedirects: 0 },
    );

    /*
     * A cached refusal is a customer told they own nothing; a cached
     * redirect is a signed URL served to the next person. `no-store` is
     * the only directive that forbids writing it down at all, and
     * `Vary: Cookie` protects against a cache that ignores it.
     */
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(response.headers().vary).toContain('Cookie');
  });
});
