/**
 * playwright.config.ts
 * Configuration for the end-to-end tests.
 * Read by: `pnpm e2e` and the CI workflow.
 *
 * What E2E is FOR, and what it is not for
 * ---------------------------------------
 * These tests drive a REAL browser against a REAL server talking to a REAL
 * database. Nothing is mocked, which is the point and also the cost: they
 * are roughly a hundred times slower than a Vitest component test and they
 * fail for reasons that have nothing to do with your code - a port in use,
 * a slow machine, a database that has not finished migrating.
 *
 * So the rule is: a question goes to the CHEAPEST tool that can answer it.
 *
 *   money.test.ts         pure logic, microseconds
 *   product-card.test.tsx one component in jsdom, milliseconds
 *   catalog.integration   real SQL, tens of milliseconds
 *   THIS                  the whole stack in a browser, seconds
 *
 * What only this layer can answer: does the server actually render that
 * page, does navigation work, does a filter link change what comes back
 * from the database, does the browser's own radio-group keyboard behaviour
 * work - the thing jsdom explicitly does not implement.
 *
 * A suite that tests button colours here will take ten minutes and get
 * switched off. Keep it to journeys.
 */
import { defineConfig, devices } from '@playwright/test';

/*
 * The server these tests drive.
 *
 * When E2E_BASE_URL is set, the suite runs against a server somebody else
 * started - in CI that is the real production CONTAINER, which is a far
 * better thing to test than a dev server. Locally it defaults to `pnpm
 * dev`, started below.
 */
const externalBaseURL = process.env.E2E_BASE_URL;

/*
 * `localhost`, NOT `127.0.0.1`, and this cost an hour to find.
 *
 * They resolve to the same machine, so the pages loaded fine and the
 * catalogue tests all passed. But the Next DEV server ties its hot-reload
 * WebSocket to the origin you browsed from: served over 127.0.0.1 the
 * socket handshake failed, the dev runtime never finished booting, and
 * React never HYDRATED. Server-rendered HTML looked perfect while no
 * client component ever came alive.
 *
 * The symptom was the theme toggle's placeholder never turning into
 * radios, which looks exactly like a broken component. The only hint was
 * `ERR_INVALID_HTTP_RESPONSE` on a WebSocket in the console.
 *
 * Worth remembering as a shape, not a fact about this app: when
 * server-rendered content is right but nothing is interactive, suspect
 * hydration, and check the console before the component.
 */
const baseURL = externalBaseURL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './tests/e2e',

  /*
   * Fail the build if someone commits `test.only`. It is the easiest
   * mistake in testing: you focus one test while debugging, push, and CI
   * cheerfully runs that one test and reports green.
   */
  forbidOnly: !!process.env.CI,

  // Retry in CI only. Locally a flake should be seen and fixed; in CI a
  // single retry absorbs genuine infrastructure noise without hiding a
  // test that fails consistently.
  retries: process.env.CI ? 1 : 0,

  /*
   * One worker in CI. The runner has two cores, and parallel browsers on
   * two cores produce timeouts that look like bugs.
   *
   * Spread rather than `workers: process.env.CI ? 1 : undefined`, because
   * tsconfig sets exactOptionalPropertyTypes: with that on, "absent" and
   * "present and holding undefined" are different types, and Playwright's
   * option is typed to accept the first but not the second. The spread
   * leaves the key out entirely, which is what "use the default" means.
   */
  ...(process.env.CI ? { workers: 1 } : {}),

  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',

  use: {
    baseURL,
    // Keep the evidence from a failure, discard it from a pass. A trace is
    // a full recording - DOM, network, console - openable with
    // `npx playwright show-trace`. Keeping them all would fill the disk.
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    /*
     * A phone viewport, because this store's visitors are largely on one
     * and the layout genuinely differs there: the filter rail stacks and
     * the navigation becomes a drawer. Those are different code paths, not
     * just a narrower version of the same page.
     */
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
    },
  ],

  /*
   * Playwright starts the dev server itself and waits for it to answer -
   * but only when nobody gave it a server to use.
   *
   * reuseExistingServer means that if you already have `pnpm dev` running,
   * it drives that rather than fighting over the port.
   *
   * With E2E_BASE_URL set there is no webServer key at all, so Playwright
   * starts nothing and simply points at what is already running. That is
   * how CI drives the production container: the same tests, against the
   * artifact that actually ships, instead of a dev server that behaves
   * differently (see the hydration note above for how differently).
   */
  ...(externalBaseURL
    ? {}
    : {
        webServer: {
          command: 'pnpm dev',
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});
