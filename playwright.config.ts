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

  /*
   * One retry everywhere, which is a change from "CI only" and worth the
   * explanation, because the usual advice is the opposite: locally a flake
   * should be seen and fixed rather than retried away.
   *
   * The exception is a dependency we do not control. Sign-up and password
   * reset both call api.pwnedpasswords.com, and the breach check fails
   * CLOSED — if the service does not answer, the sign-up is refused with
   * "Failed to check password. Please try again later." That is the right
   * behaviour for the product: quietly accepting an unchecked password
   * would defeat the point of checking. It also means a slow third party
   * shows up as a failed test, and it was seen twice: once as a
   * thirty-six-second cold DNS and TLS handshake, once mid-suite.
   *
   * A retry is honest about that. It absorbs a transient outage without
   * hiding anything, because a test that fails for a real reason fails
   * both times. What it must not become is a reason to stop reading
   * failures — a test that needs its retry regularly is telling you
   * something, and in this case it would be telling you that sign-up is
   * unavailable whenever HIBP is slow. That risk is recorded in
   * docs/IMPLEMENTATION-PLAN.md rather than hidden here.
   */
  retries: 1,

  /*
   * One worker in CI, four locally, and neither number is about CPU count.
   *
   * CI's runner has two cores, and parallel browsers on two cores produce
   * timeouts that look like bugs.
   *
   * Locally the limit is the server, not the machine. Playwright's default
   * is half the cores — seven here — and seven browsers against one
   * `next dev` process is far worse than it sounds, because the dev server
   * compiles each route the first time it is asked for. Seven workers
   * arriving at once all wait on the same compile, and the ones at the
   * back of the queue blow their timeouts. Add the password suite, where
   * every sign-up waits on a real request to api.pwnedpasswords.com, and
   * the result was ten failures out of fifty-two — in a run where every
   * spec passed when run on its own.
   *
   * That is the signature worth recognising: tests that pass alone and
   * fail together are usually competing for something, and the fix is to
   * stop competing rather than to raise every timeout until it hides.
   *
   * Spread rather than a ternary with undefined, because tsconfig sets
   * exactOptionalPropertyTypes: with that on, "absent" and "present and
   * holding undefined" are different types, and Playwright's option
   * accepts the first but not the second. The spread leaves the key out
   * entirely, which is what "use the default" means.
   */
  workers: process.env.CI ? 1 : 4,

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

      /* Runs in its own project, last. See that project for why. */
      testIgnore: /zz-rate-limit\.spec\.ts/,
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

      /*
       * The password suite runs on chromium only, and this exclusion is a
       * deliberate decision rather than a workaround.
       *
       * Those tests assert server behaviour — a breach check refusing a
       * password, an unconfirmed address being unable to sign in, a reset
       * revoking another browser's session. None of it depends on the
       * viewport, so running it a second time at phone width proves
       * nothing new.
       *
       * It does cost something real. Every sign-up and reset in that file
       * calls api.pwnedpasswords.com, which rate-limits, and running the
       * file twice doubled the requests. The result was repeated failures
       * with "Failed to check password. Please try again later." — our own
       * fail-closed message, fired because a third party had had enough,
       * and not fixed by a retry because the second attempt was throttled
       * too.
       *
       * The forms themselves are shared components covered by the jsdom
       * suite, and the phone layout of the surrounding page is covered by
       * the other specs that do run here.
       */
      testIgnore: /(password-auth|zz-rate-limit)\.spec\.ts/,
    },

    /*
     * The rate-limit check gets a project of its own, and it has to be
     * this rather than merely a file that sorts last.
     *
     * That spec deliberately spends a whole rate-limit allowance, and
     * Better Auth's counter does NOT slide: it resets only after sixty
     * seconds with no request at all, and otherwise accumulates.
     *
     *     if (now - data.lastRequest >= windowInMs) -> count = 1
     *     if (data.count >= rule.max)               -> refuse
     *
     * So anything that runs afterwards, with no sixty-second gap, inherits
     * an exhausted bucket.
     *
     * Naming the file `zz-` was the first attempt and it was not enough,
     * which is worth writing down: alphabetical order is only order WITHIN
     * a project. The spec ran at the end of chromium, mobile started
     * immediately after, and mobile's magic-link tests failed on a budget
     * chromium had already spent. The symptom was three failures that
     * looked like a broken sign-in and were nothing of the kind.
     *
     * `dependencies` is the real fix: Playwright finishes both other
     * projects before this one starts, whatever the files are called.
     */
    {
      name: 'rate-limit',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /zz-rate-limit\.spec\.ts/,
      dependencies: ['chromium', 'mobile'],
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
