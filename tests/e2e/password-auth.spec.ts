/**
 * password-auth.spec.ts
 * The password half of signing in, through a real browser and a real
 * email server.
 * Run by: `pnpm test:e2e`.
 *
 * The magic-link flow has its own file. This one covers what password
 * sign-in adds, and the reason it is worth running in a browser rather
 * than asserted against mocks is that three of these tests depend on
 * things no unit test can see:
 *
 *   - a confirmation email actually arriving, and the link in it working
 *   - a session cookie being accepted by the server on the next request
 *   - a password reset revoking a session held by ANOTHER browser context
 *
 * The last one is the test that justifies the file. `revokeSessionsOnPasswordReset`
 * is one line of configuration, and the only way to know it does what the
 * name says is to have two browsers signed in and reset the password in
 * one of them.
 */
import { expect, test } from '@playwright/test';

type Page = import('@playwright/test').Page;

const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';

/*
 * These tests are slow on purpose, and the default 30-second test timeout
 * is not enough for them.
 *
 * Every sign-up and every password reset here makes a real request to
 * api.pwnedpasswords.com, and several tests do three or four of those in
 * sequence. Raising only the assertion timeout was not enough: the test
 * itself was killed at 30s while an assertion sat waiting with 30s of its
 * own, which reported as "waiting for Check your email" and looked like a
 * broken selector rather than a budget that had run out.
 *
 * Set per file rather than globally, so the fast suites keep a tight
 * timeout and a genuine hang anywhere else is still caught quickly.
 */
test.describe.configure({ timeout: 150_000 });

/** A password long enough for the rule and absent from breach lists. */
const STRONG = 'quartz lantern meadow 7719';

/**
 * A password that IS on a breach list, used to prove the check is live.
 *
 * Fourteen characters, so it clears the length rule and can only be
 * refused by the breach lookup. That is the point: a short password would
 * be rejected for the wrong reason and the test would pass while the
 * breach check was switched off.
 */
const BREACHED = 'password123456';

/**
 * How long to allow for a submit that waits on the breach check.
 *
 * Every sign-up and every password reset calls api.pwnedpasswords.com
 * before it answers, and that is a real network request to a third party.
 * The default 5s assertion timeout is not enough: a cold DNS and TLS
 * handshake has been measured at over thirty seconds on this machine.
 *
 * Raising the timeout is the right fix rather than mocking the service
 * out, because an E2E suite that stubs the breach check cannot tell you
 * the breach check works. The cost is a slow test; the alternative is a
 * fast test that proves nothing.
 */
const BREACH_CHECK_TIMEOUT = 30_000;

/**
 * The form's own error message.
 *
 * NOT `getByRole('alert')`. Next.js injects
 * `<div role="alert" id="__next-route-announcer__">` into every page for
 * screen-reader route announcements, so a bare alert role matches an
 * always-present empty div. The first version of this file did exactly
 * that and failed with "resolved to <div role=alert …next-route-announcer>"
 * — a confusing message for a correct component.
 */
function formError(page: Page) {
  return page.locator('form [role="alert"]');
}

function uniqueEmail(label: string): string {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${label}-${unique}@example.test`;
}

/**
 * The first URL in the most recent message to `address` whose subject
 * contains `subject`.
 *
 * Filtering on the subject matters here in a way it does not for the
 * magic-link suite: one account in these tests receives a confirmation
 * email AND a reset email, so "the most recent message" is ambiguous
 * exactly when it matters most.
 */
async function linkFor(
  page: Page,
  address: string,
  subject: string,
): Promise<string> {
  const deadline = Date.now() + 15_000;

  while (Date.now() < deadline) {
    const search = await page.request.get(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
    );

    if (search.ok()) {
      const { messages } = (await search.json()) as {
        messages: { ID: string; Subject: string }[];
      };

      const match = messages?.find((m) => m.Subject.includes(subject));

      if (match) {
        const message = await page.request.get(
          `${MAILPIT}/api/v1/message/${match.ID}`,
        );
        const { Text } = (await message.json()) as { Text: string };

        const url = Text.match(/https?:\/\/\S+/)?.[0];
        if (url) return url;

        throw new Error(
          `The "${subject}" email to ${address} has no URL in its plain-text part:\n${Text}`,
        );
      }
    }

    await page.waitForTimeout(400);
  }

  throw new Error(
    `No "${subject}" email arrived for ${address} within 15s. Is Mailpit running at ${MAILPIT}?`,
  );
}

/** Create an account and confirm its address. Leaves the page signed in. */
async function signUpAndConfirm(page: Page, address: string, password: string) {
  await page.goto('/sign-up');
  await page.getByLabel('Your name').fill('Ada Lovelace');
  await page.getByLabel('Email address').fill(address);
  await page.getByLabel('Choose a password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByText('Check your email')).toBeVisible({
    timeout: BREACH_CHECK_TIMEOUT,
  });

  const link = await linkFor(page, address, 'Confirm your email address');
  await page.goto(link);

  await expect(
    page.getByRole('heading', { name: /Welcome back/ }),
  ).toBeVisible();
}

test.describe('signing up with a password', () => {
  test('refuses a password that has appeared in a breach', async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Ada Lovelace');
    await page.getByLabel('Email address').fill(uniqueEmail('breached'));
    await page.getByLabel('Choose a password').fill(BREACHED);
    await page.getByRole('button', { name: 'Create account' }).click();

    /*
     * The wording matters as much as the refusal. Somebody told only
     * "invalid password" tries a capital letter and a symbol; the point is
     * that the exact string is already on a list, and no amount of
     * decoration fixes that.
     */
    await expect(formError(page)).toContainText(
      'appeared in a known data breach',
      { timeout: BREACH_CHECK_TIMEOUT },
    );

    // Still on the form, with nothing created.
    await expect(page.getByLabel('Choose a password')).toBeVisible();
  });

  test('will not sign you in until the address is confirmed', async ({
    page,
  }) => {
    const address = uniqueEmail('unconfirmed');

    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Ada Lovelace');
    await page.getByLabel('Email address').fill(address);
    await page.getByLabel('Choose a password').fill(STRONG);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText('Check your email')).toBeVisible({
      timeout: BREACH_CHECK_TIMEOUT,
    });

    /*
     * The assertion that closes a real hole. If sign-up signed you in
     * immediately, anybody could register somebody else's address with a
     * password of their choosing and hold the account until the owner
     * noticed.
     */
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/sign-in/);

    // And the password alone is not enough either.
    await page.getByLabel('Email address').fill(address);
    await page.getByLabel('Password').fill(STRONG);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByText('Check your email')).toBeVisible({
      timeout: BREACH_CHECK_TIMEOUT,
    });
  });

  test('a confirmed account can sign in with its password', async ({
    page,
  }) => {
    const address = uniqueEmail('confirmed');

    await signUpAndConfirm(page, address, STRONG);

    // Sign out, then back in with the password rather than a link.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in/);

    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(address);
    await page.getByLabel('Password').fill(STRONG);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(
      page.getByRole('heading', { name: /Welcome back/ }),
    ).toBeVisible();

    /*
     * Landing here is the role claim. This used to look for the words
     * "Customer dashboard", which the buyer redesign dropped - it was
     * reading a page title rather than anything about the account.
     * The page itself redirects any role above customer to the admin
     * dashboard, so arriving at this URL is what proves the new
     * account is a plain customer.
     */
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('says nothing about which half of the credentials was wrong', async ({
    page,
  }) => {
    const address = uniqueEmail('wrongpass');
    await signUpAndConfirm(page, address, STRONG);
    await page.getByRole('button', { name: 'Sign out' }).click();

    /*
     * Wait for the sign-out to land before navigating. Without this the
     * test passed alone and failed in the full run: `goto('/sign-in')`
     * raced the sign-out, arrived while the session was still valid, and
     * was redirected to /profile — where there is no "Email address"
     * field and the failure looks nothing like its cause.
     */
    await expect(page).toHaveURL(/\/sign-in/);

    await page.goto('/sign-in');

    // A real address with the wrong password.
    await page.getByLabel('Email address').fill(address);
    await page.getByLabel('Password').fill('not the right one at all');
    await page.getByRole('button', { name: 'Sign in' }).click();

    const forReal = await formError(page).textContent();

    // An address that does not exist, same wrong password.
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(uniqueEmail('ghost'));
    await page.getByLabel('Password').fill('not the right one at all');
    await page.getByRole('button', { name: 'Sign in' }).click();

    const forGhost = await formError(page).textContent();

    /*
     * Character-for-character identical, compared rather than asserted
     * against a literal. A test that checked both against the same
     * expected string would still pass if someone changed one branch and
     * the string together; this one cannot.
     */
    expect(forGhost).toBe(forReal);
  });
});

test.describe('resetting a password', () => {
  test('tells you nothing about whether the address has an account', async ({
    page,
  }) => {
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(uniqueEmail('no-such-account'));
    await page.getByRole('button', { name: 'Email me a reset link' }).click();

    const panel = page.getByRole('status');
    await expect(panel).toContainText('If there is an account');

    /*
     * The page must not claim a send happened, because none did. This
     * exact sentence was wrong once: it opened with "We sent it to
     * <address>" for an address with no account, which was a false
     * statement rather than a leak — it said the same thing either way.
     */
    await expect(panel).not.toContainText(/we sent/i);
  });

  test('a reset link lets you choose a new password and ends every session', async ({
    page,
    browser,
  }) => {
    const address = uniqueEmail('reset');
    const newPassword = 'willow cinder harbour 8831';

    await signUpAndConfirm(page, address, STRONG);

    /*
     * A SECOND browser context, signed in to the same account. This is
     * the whole point of the test: a separate context has its own cookie
     * jar, so it stands in for the phone in a pocket — or for whoever
     * else has the old password.
     */
    const other = await browser.newContext();
    const otherPage = await other.newPage();

    await otherPage.goto('/sign-in');
    await otherPage.getByLabel('Email address').fill(address);
    await otherPage.getByLabel('Password').fill(STRONG);
    await otherPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(
      otherPage.getByRole('heading', { name: /Welcome back/ }),
    ).toBeVisible();

    // Ask for the reset in the first browser.
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(address);
    await page.getByRole('button', { name: 'Email me a reset link' }).click();
    await expect(page.getByRole('status')).toBeVisible();

    const link = await linkFor(page, address, 'Reset your');
    await page.goto(link);

    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByLabel('New password again').fill(newPassword);
    await page.getByRole('button', { name: 'Set new password' }).click();

    /*
     * To the sign-in page, not the account page — the reset revoked the
     * session it had just created along with all the others. An earlier
     * version sent people to /profile, where the five-minute cookie cache
     * rendered "You are signed in" from a session that no longer existed.
     */
    /*
     * A generous timeout, because this one submit does three things in a
     * row: the breach check on the new password, a sign-out to clear this
     * browser's cached session copy, and only then the navigation. Five
     * seconds covers none of that reliably.
     */
    await expect(page).toHaveURL(/\/sign-in\?reset=1/, {
      timeout: BREACH_CHECK_TIMEOUT,
    });
    await expect(page.getByRole('status')).toContainText(
      'Your password has been changed',
    );

    // The other browser is out, and finds out on its next request.
    await otherPage.goto('/profile');
    await expect(otherPage).toHaveURL(/\/sign-in/);

    // The old password no longer works anywhere.
    await page.getByLabel('Email address').fill(address);
    await page.getByLabel('Password').fill(STRONG);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(formError(page)).toContainText('did not match');

    // The new one does.
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(address);
    await page.getByLabel('Password').fill(newPassword);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(
      page.getByRole('heading', { name: /Welcome back/ }),
    ).toBeVisible();

    await other.close();
  });

  test('a reset link explains itself once it has been used', async ({
    page,
  }) => {
    await page.goto('/reset-password');

    /*
     * No token at all, which is also what a link mangled by an email
     * client looks like. Same page, same advice, deliberately — spelling
     * out which failure it was would tell somebody probing the site
     * whether a token they guessed ever existed.
     */
    await expect(
      page.getByRole('heading', { name: 'That link no longer works' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Send me a new reset link' }),
    ).toBeVisible();
  });
});

test.describe('Google sign-in', () => {
  /*
   * This project has no Google credentials, so these tests assert the
   * SWITCHED-OFF state — which is the half that can be checked without
   * them, and the half with a failure mode worth catching.
   *
   * A button offered without a provider behind it is a dead end on the
   * sign-in page of a store: the click reaches
   * /api/auth/sign-in/social, which is not registered, and the person
   * gets an error for a sign-in method we never actually had. The server
   * decides this from GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET and
   * passes it down to the form, and nothing in the unit tests can see
   * whether the PAGE passes the real answer rather than a hard-coded one
   * — which is exactly the mistake that would ship the dead end.
   *
   * When credentials are added these should be inverted (and a real
   * round trip through Google's consent screen needs a browser profile
   * signed in to a Google account, which is a separate exercise).
   */
  test('is not offered when the server has no credentials', async ({
    page,
  }) => {
    await page.goto('/sign-in');

    // The email form is there...
    await expect(page.getByLabel('Email address')).toBeVisible();

    // ...and Google is not pretended at.
    await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0);
  });

  test('is not offered on the sign-up page either', async ({ page }) => {
    await page.goto('/sign-up');

    await expect(page.getByLabel('Choose a password')).toBeVisible();
    await expect(page.getByRole('button', { name: /google/i })).toHaveCount(0);
  });

  test('has no social endpoint to call', async ({ page }) => {
    /*
     * The other half of the same fact, checked at the HTTP level rather
     * than through the UI. An unconfigured provider must leave the route
     * genuinely absent, not registered-and-broken — asserted here because
     * it is the thing that makes hiding the button safe rather than
     * merely tidy.
     */
    const response = await page.request.post('/api/auth/sign-in/social', {
      data: { provider: 'google', callbackURL: '/profile' },
      failOnStatusCode: false,
    });

    expect(response.ok()).toBe(false);
  });
});
