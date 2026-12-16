/**
 * api-v1.spec.ts
 * The /api/v1 surface, exercised as a real HTTP client would.
 *
 * Why this is worth testing through Playwright at all, when the
 * serialisers already have 27 fast unit tests: those tests prove the
 * MAPPING is right. Only a real request proves the wiring is - that a
 * session cookie is read correctly inside a Route Handler (a different
 * execution path from a Server Component), that the headers survive the
 * framework, and that an unauthenticated call is refused rather than
 * redirected.
 *
 * Written to depend on no fixed slug and no seeded order, so it behaves
 * the same against a development server and against the production
 * container. The product tests bootstrap from the list endpoint instead
 * of naming a workbook that a future seed change might rename.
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

test.describe('the public catalogue endpoints', () => {
  test('lists products with pagination metadata', async ({ request }) => {
    const response = await request.get('/api/v1/products');

    expect(response.status()).toBe(200);

    const body = await response.json();

    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
    /*
     * `meta` is what makes the list usable by a client that cannot see
     * the whole catalogue in one request. Asserted as numbers rather
     * than fixed values, because the seed may grow.
     */
    expect(typeof body.meta.total).toBe('number');
    expect(typeof body.meta.pageCount).toBe('number');
    expect(body.meta.page).toBe(1);
  });

  test('lets a CDN cache the catalogue, briefly', async ({ request }) => {
    const response = await request.get('/api/v1/products');
    const cache = response.headers()['cache-control'] ?? '';

    expect(cache).toContain('public');
    expect(cache).toContain('s-maxage');
  });

  test('serves one product, addressed by slug', async ({ request }) => {
    /*
     * The slug comes from the list rather than being hardcoded, so this
     * test cannot break when a workbook is renamed.
     */
    const list = await request.get('/api/v1/products?perPage=1');
    const { data } = await list.json();
    const slug = data[0].slug as string;

    const response = await request.get(`/api/v1/products/${slug}`);

    expect(response.status()).toBe(200);

    const body = await response.json();

    expect(body.data.slug).toBe(slug);
    expect(body.data).toHaveProperty('descriptionMd');
    expect(body.data).toHaveProperty('pageCount');
  });

  test('never leaks the storage key or the checksum', async ({ request }) => {
    /*
     * The one assertion here that would matter on the day it failed. A
     * storage key IS the download; this endpoint is public, so a leak
     * would hand over every paid workbook to anybody who asked.
     */
    const list = await request.get('/api/v1/products?perPage=1');
    const { data } = await list.json();

    const response = await request.get(`/api/v1/products/${data[0].slug}`);
    const text = await response.text();

    expect(text).not.toMatch(/storageKey|storage_key|checksum|s3:\/\//i);
  });

  test('answers 404 for a product that does not exist', async ({ request }) => {
    const response = await request.get('/api/v1/products/no-such-workbook');

    expect(response.status()).toBe(404);
    expect((await response.json()).error.code).toBe('ISK-API-404');
  });
});

test.describe('the owner-scoped endpoints, with nobody signed in', () => {
  /*
   * The security core of this file. These must be 401 - not 200 with an
   * empty list, which would be a quiet lie, and not a 302 to /sign-in,
   * which an HTTP client cannot use as an answer.
   */
  for (const path of ['/api/v1/orders', '/api/v1/library']) {
    test(`refuses ${path} with 401`, async ({ request }) => {
      const response = await request.get(path);

      expect(response.status()).toBe(401);
      expect((await response.json()).error.code).toBe('ISK-API-401');
    });
  }

  test('refuses a single order with 401 rather than a redirect', async ({
    request,
  }) => {
    const response = await request.get(
      '/api/v1/orders/00000000-0000-7000-8000-000000000000',
      { maxRedirects: 0 },
    );

    expect(response.status()).toBe(401);
  });

  test('never caches a refusal', async ({ request }) => {
    const response = await request.get('/api/v1/orders');

    expect(response.headers()['cache-control'] ?? '').toContain('no-store');
  });
});

test.describe('the owner-scoped endpoints, signed in', () => {
  test('serve the session owner their own, empty, records', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail('zz-api-v1'));

    /*
     * `page.request` shares the browser context's cookies, so this is a
     * genuine authenticated API call - the thing no unit test can prove,
     * because reading a session inside a Route Handler is a different
     * path from reading one in a Server Component.
     */
    const orders = await page.request.get('/api/v1/orders');
    const library = await page.request.get('/api/v1/library');

    expect(orders.status()).toBe(200);
    expect(library.status()).toBe(200);

    /* A brand-new account owns nothing, and both say so as empty lists. */
    expect((await orders.json()).data).toEqual([]);
    expect((await library.json()).data).toEqual([]);

    /* And neither may ever be written to a shared or on-disk cache. */
    expect(orders.headers()['cache-control'] ?? '').toContain('no-store');
    expect(library.headers()['cache-control'] ?? '').toContain('no-store');
  });

  test('answer 404, not 403, for an order belonging to nobody', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail('zz-api-404'));

    /*
     * A well-formed id that does not exist. 403 would confirm which ids
     * are real, letting anybody with a list sort it by reading status
     * codes; 404 tells them nothing they did not bring with them.
     */
    const response = await page.request.get(
      '/api/v1/orders/00000000-0000-7000-8000-000000000000',
    );

    expect(response.status()).toBe(404);
  });

  test('answer 404, not 500, for an id that is not a UUID at all', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail('zz-api-bad'));

    /*
     * `orders.id` is a uuid column, so a junk id reaches Postgres as a
     * malformed literal and the driver throws. Left unhandled that is a
     * 500 - an error status for what is really just a wrong URL, and one
     * that puts a database error in the logs for every passing scanner.
     */
    const response = await page.request.get('/api/v1/orders/not-a-uuid');

    expect(response.status()).toBe(404);
  });
});
