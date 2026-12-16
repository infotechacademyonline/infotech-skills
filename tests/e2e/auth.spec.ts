/**
 * auth.spec.ts
 * Signing in, in a real browser, through a real email.
 *
 * This is the one test in the repository that exercises the whole loop:
 * form → HTTP endpoint → database row → SMTP → inbox → link → session
 * cookie → guarded page. Every piece of that has its own faster test, and
 * none of them would catch the failures that matter most here, which all
 * live in the joins: a callbackURL that points somewhere unreachable, a
 * cookie the browser declines because of its attributes, a link that is
 * correct in the database and mangled in the email.
 *
 * It reads the email from Mailpit, the mail catcher in docker-compose.yml.
 * Mailpit accepts every message and delivers none, so this is a complete
 * sign-in that cannot reach a real person's inbox — which is exactly why
 * the project has run one since phase 0.
 *
 * In CI these run against the PRODUCTION container, not a dev server, so
 * they also prove that the standalone image can sign somebody in.
 */
import { expect, test } from '@playwright/test';

type Page = import('@playwright/test').Page;

/**
 * Mailpit's HTTP inbox.
 *
 * Reached directly rather than through the app's baseURL: it is a separate
 * service on its own port, and in CI the app under test is a container
 * while Mailpit's port is published on the host.
 */
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

/**
 * A fresh address for every test.
 *
 * Tests share one Mailpit and may run in parallel, across two browser
 * projects, with a retry in CI. An address reused between them would mean
 * one test reading another's magic link — which fails in a way that looks
 * like flakiness and is actually a test-design bug.
 */
function uniqueEmail(label: string): string {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${label}-${unique}@example.test`;
}

/**
 * The sign-in URL from the most recent message to `address`.
 *
 * Polls, because sending is asynchronous: the endpoint answers as soon as
 * the row is written, and SMTP delivery lands a moment later. Polling with
 * a deadline is honest about that; a fixed sleep is either too short on a
 * loaded CI runner or wasted time on a laptop.
 */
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

        throw new Error(
          `The sign-in email to ${address} contains no URL in its plain-text part:\n${Text}`,
        );
      }
    }

    await page.waitForTimeout(400);
  }

  throw new Error(
    `No sign-in email arrived for ${address} within 15s. Is Mailpit running at ${MAILPIT}?`,
  );
}

/**
 * Switch the form to the magic-link method, fill it in and submit it.
 *
 * The toggle click is not optional, and its absence is what broke this
 * helper when password sign-in arrived: the form now opens in password
 * mode, so "Email me a sign-in link" is not on the page until the method
 * is switched. Worth noting that every test in this file failed at once
 * and all of them failed on the same missing button — the shape of a
 * helper that has drifted from the UI, not of seven separate bugs.
 */
async function requestMagicLink(page: Page, address: string) {
  await page.getByRole('button', { name: 'Email me a link instead' }).click();
  await page.getByLabel('Email address').fill(address);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
}

test.describe('signing in', () => {
  test('the header offers a way in when nobody is signed in', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  });

  test('a protected page sends you to sign in, and remembers where you were going', async ({
    page,
  }) => {
    await page.goto('/profile');

    /*
     * The returnTo in the URL is the whole point. Without it someone who
     * followed a link to their library lands on a generic account page
     * after signing in and has to find their way back.
     */
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fprofile$/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  test('a magic link signs you in and the header changes', async ({ page }) => {
    const address = uniqueEmail('flow');

    await page.goto('/sign-in');
    await requestMagicLink(page, address);

    const link = await magicLinkFor(page, address);
    await page.goto(link);

    // The callbackURL took effect.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole('heading', { name: /Welcome back/ }),
    ).toBeVisible();

    await page.goto('/profile');

    /*
     * The server knows who this is — asserted inside #main, not across
     * the whole page.
     *
     * An unscoped getByText(address) matched twice and failed with a
     * strict-mode violation: the address appears in the page body AND in
     * the header's account menu. It had been passing by luck, because the
     * header asks for the session separately from the browser and had not
     * usually answered yet when this line ran. Any change that shifts
     * that timing turns a passing test red for no reason connected to
     * what it is checking.
     *
     * The header is the subject of the NEXT assertion, so keeping this
     * one to the page body is also what makes the two lines test two
     * different things.
     */
    await expect(page.locator('#main').getByText(address)).toBeVisible();

    // ...and so does the header, which asks separately, in the browser.
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('a new account starts as a customer with a confirmed email', async ({
    page,
  }) => {
    const address = uniqueEmail('role');

    await page.goto('/sign-in');
    await requestMagicLink(page, address);
    await page.goto(await magicLinkFor(page, address));
    await page.goto('/profile');

    /*
     * Both of these are security claims, not cosmetics. The role decides
     * what the account can reach, and it must never default to anything
     * above customer. The confirmation is what using the link proves:
     * whoever clicked it can read that mailbox.
     */
    await expect(page.getByText('Customer')).toBeVisible();
    await expect(page.getByText('Yes')).toBeVisible();
  });

  test('signing out ends the session and closes the protected page', async ({
    page,
  }) => {
    const address = uniqueEmail('signout');

    await page.goto('/sign-in');
    await requestMagicLink(page, address);
    await page.goto(await magicLinkFor(page, address));
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole('button', { name: 'Sign out' }).click();

    /*
     * Not just "the header changed". The account page was already rendered
     * on screen with this person's details in it, and signing out has to
     * take that away — which is why the component calls router.refresh()
     * rather than only clearing its own state. If this ever regresses, a
     * signed-out visitor sits looking at their own library.
     */
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fdashboard$/);
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  });

  test('a link that has already been used explains itself', async ({
    page,
  }) => {
    const address = uniqueEmail('replay');

    await page.goto('/sign-in');
    await requestMagicLink(page, address);

    const link = await magicLinkFor(page, address);

    await page.goto(link);
    await expect(page).toHaveURL(/\/dashboard$/);

    /*
     * Clear the session before replaying, and the reason is worth keeping.
     *
     * Written without this, the test failed: the second visit landed on
     * /profile. Both halves were behaving correctly and the TEST was
     * wrong. The stale link does redirect to /sign-in?error=…, but the
     * browser still held a valid session, and the sign-in page sends a
     * signed-in visitor straight on — being signed in IS the resolution,
     * and an error about a link you no longer need would only confuse.
     *
     * The case the message exists for is the other one: a link opened
     * after it expired, or on a different device, by someone who is not
     * signed in. That is what clearing the cookies models.
     */
    await page.context().clearCookies();

    // Same link, second time. Magic links are single use (blueprint §17).
    await page.goto(link);

    await expect(page).toHaveURL(/\/sign-in\?error=/);
    await expect(page.getByText(/sign-in link no longer works/i)).toBeVisible();
  });

  test('refuses to send you to another site after signing in', async ({
    page,
  }) => {
    const address = uniqueEmail('redirect');

    /*
     * The open-redirect case, end to end. isSafeReturnPath is unit-tested
     * exhaustively; what this adds is that the PAGE honours it — that the
     * rejected value is dropped rather than passed to the form and used as
     * the callbackURL. The unit test cannot see that wiring.
     */
    await page.goto('/sign-in?returnTo=%2F%2Fevil.example');
    await requestMagicLink(page, address);
    await page.goto(await magicLinkFor(page, address));

    expect(new URL(page.url()).hostname).not.toBe('evil.example');
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
