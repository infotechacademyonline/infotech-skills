/**
 * account.spec.ts
 * The library and the active-sessions list, through a real browser.
 * Covers step 2.4.
 *
 * What is worth testing end to end here, and what is not
 * ------------------------------------------------------
 * The device-name parsing and the repository's ownership check already
 * have their own fast tests - 17 unit tests and 10 against real Postgres.
 * Repeating them through a browser would be slow and would prove nothing
 * new.
 *
 * What only a browser can show is the part that spans the whole stack:
 * that a <form action={serverAction}> really does end a session, that the
 * page re-renders without it, and that the ended session genuinely cannot
 * reach a protected page afterwards. That last assertion is the one that
 * matters: a list that merely stops DISPLAYING a session, while its
 * cookie still works, would pass a shallower test and be a security hole.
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

/** Sign in by magic link, landing on the customer dashboard. */
async function signIn(page: Page, address: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Email me a link instead' }).click();
  await page.getByLabel('Email address').fill(address);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await page.goto(await magicLinkFor(page, address));
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe('the library', () => {
  test('is behind the sign-in guard, and remembers where you were going', async ({
    page,
  }) => {
    await page.goto('/profile/library');

    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fprofile%2Flibrary$/);
  });

  test('says plainly that it is empty for a new account', async ({ page }) => {
    await signIn(page, uniqueEmail('zz-lib-empty'));

    await page.goto('/profile/library');

    /* "My Library" since the buyer redesign, which settled on that
       wording in the nav, on the dashboard and here. */
    await expect(
      page.getByRole('heading', { name: 'My Library' }),
    ).toBeVisible();
    await expect(page.getByText('Nothing here yet')).toBeVisible();

    /*
     * The empty state must offer a way out. An empty page that only says
     * "nothing here" leaves somebody who has just signed up with nowhere
     * to go but the back button.
     */
    /* Scoped to #main: the site header carries its own "Browse
       workbooks" button on every page, so an unscoped lookup matches two
       links and Playwright's strict mode rightly refuses to guess. */
    await expect(
      page.locator('#main').getByRole('link', { name: 'Browse workbooks' }),
    ).toBeVisible();
  });

  test('is reachable from the account page', async ({ page }) => {
    await signIn(page, uniqueEmail('zz-lib-nav'));
    await page.goto('/profile');

    /*
     * The library moved since this was written. The account nav's
     * "My Library" now opens /dashboard, which is the library view -
     * it names itself My Library, counts what you own and lists it.
     * The older /profile/library still exists and holds the full
     * list, reached from there once there is more than a screenful.
     *
     * What this test is for is unchanged: somebody on their account
     * page can get to their library by clicking, not by typing a URL.
     * It asserts that and not the particular path, because a new
     * account owns nothing and so never sees the "Show all" link.
     */
    await page.getByRole('link', { name: 'My Library' }).first().click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole('heading', { name: 'My Library' }),
    ).toBeVisible();
  });
});

test.describe('active sessions', () => {
  test('lists this device and marks it as the current one', async ({
    page,
  }) => {
    await signIn(page, uniqueEmail('zz-sess-one'));
    await page.goto('/profile');

    await expect(
      page.getByRole('heading', { name: 'Where you are signed in' }),
    ).toBeVisible();

    /*
     * "This device" is the label that makes the list usable. Without it a
     * person cannot tell which row is the browser in front of them, and
     * the safe action becomes a guess.
     */
    /* Exactly one. The redesign briefly rendered a second, static
       copy of this label beside the real list, which is a
       contradiction waiting to happen and the same claim twice to
       anyone reading by voice. */
    await expect(page.getByText('This device')).toHaveCount(1);

    /* With only one session there is nothing else to end. */
    await expect(page.getByRole('button', { name: /End all/ })).toHaveCount(0);
  });

  test('a second sign-in appears, and ending it really ends it', async ({
    browser,
  }) => {
    const address = uniqueEmail('zz-sess-two');

    /* Two independent browser contexts are two independent cookie jars,
       which is the only honest way to have two real sessions at once. */
    const first = await browser.newContext();
    const second = await browser.newContext();

    try {
      const firstPage = await first.newPage();
      const secondPage = await second.newPage();

      await signIn(firstPage, address);
      await signIn(secondPage, address);

      /* The first browser should now see two sessions. */
      await firstPage.goto('/profile');
      await expect(
        firstPage.getByRole('button', { name: /End all 1 other session/ }),
      ).toBeVisible();

      /* End the other one from the first browser. */
      await firstPage.getByRole('button', { name: 'End session' }).click();

      await expect(
        firstPage.getByRole('button', { name: /End all/ }),
      ).toHaveCount(0);

      /*
       * The assertion that matters: the ended session's cookie must no
       * longer open a protected page. If revocation only hid a row, this
       * would still load /account.
       */
      await secondPage.goto('/profile');
      await expect(secondPage).toHaveURL(/\/sign-in/);

      /* ...while the browser that did the ending is still signed in. */
      await firstPage.goto('/profile');
      await expect(firstPage).toHaveURL(/\/profile$/);
    } finally {
      await first.close();
      await second.close();
    }
  });

  test('signing out here ends the current session', async ({ page }) => {
    await signIn(page, uniqueEmail('zz-sess-self'));
    await page.goto('/profile');

    await page.getByRole('button', { name: 'End this session' }).click();

    /* Ending your own session is just signing out: the page re-renders,
       the guard finds nobody, and you land on sign-in. */
    await expect(page).toHaveURL(/\/sign-in/);
  });
});
