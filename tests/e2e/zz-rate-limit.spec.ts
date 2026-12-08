/**
 * zz-rate-limit.spec.ts
 * Proves the magic-link rate limit is actually enforced by the running
 * container — not merely configured in a file that nobody reads.
 *
 * Why this runs in a project of its own, last
 * -------------------------------------------
 * This spec exists to EXHAUST a rate-limit bucket on purpose, so anything
 * running after it inherits an empty one. Two properties make that worse
 * than it sounds. Better Auth keys buckets on client IP and request path,
 * so the whole suite shares one allowance per path. And the counter does
 * not slide:
 *
 *     if (now - data.lastRequest >= windowInMs) -> count = 1
 *     if (data.count >= rule.max)               -> refuse
 *
 * It resets only after sixty seconds of complete silence, and otherwise
 * accumulates. A suite that keeps making requests never gets a reset.
 *
 * The first attempt at this was the `zz-` prefix, on the theory that
 * Playwright runs spec files alphabetically. The name is still here
 * because it is honest about intent, but it is NOT the mechanism, and the
 * reason is worth knowing: alphabetical order is order within a PROJECT.
 * This ran at the end of chromium, the mobile project started with no gap,
 * and three of mobile's magic-link tests failed on an allowance chromium
 * had already spent - looking exactly like a broken sign-in.
 *
 * playwright.config.ts therefore gives this spec its own project with
 * `dependencies: ['chromium', 'mobile']`, which is a real ordering
 * guarantee rather than a filename convention.
 *
 * Why it skips unless it is talking to a production container
 * ----------------------------------------------------------
 * Better Auth enables rate limiting in production and disables it in
 * development:
 *
 *     enabled: options.rateLimit?.enabled ?? isProduction
 *
 * Locally this suite drives `pnpm dev`, where the limiter is switched off,
 * so there is no 429 to find and asserting one would fail for a reason that
 * says nothing about the application. Rather than guess from an environment
 * variable, the test asks the running server what it is — /api/health
 * reports its own NODE_ENV — and skips when the answer is not production.
 *
 * This whole class of bug is why the check is worth having: the suite passed
 * for weeks against a dev server with the limiter inert, so the first CI run
 * against the real image met the limit for the first time and three tests
 * failed on 429s nobody had ever seen.
 */
import { expect, test } from '@playwright/test';

/*
 * What CI gives the container. Kept in step with the `image` job in
 * .github/workflows/ci.yml; the fallback is the shipped default, which is
 * what a developer's own `pnpm prod:up` runs with.
 */
const configuredMax = Number(process.env.AUTH_MAGIC_LINK_MAX_PER_MINUTE ?? '5');

/*
 * Serial, and one test. Two tests hammering the same bucket would make the
 * second one's result depend on the first one's timing.
 */
test.describe.configure({ mode: 'serial' });

test.describe('the magic-link rate limit', () => {
  test('returns 429 once a client has spent its allowance', async ({
    request,
    baseURL,
  }) => {
    const health = await request.get('/api/health');
    expect(health.ok()).toBe(true);
    const { environment } = (await health.json()) as { environment: string };

    test.skip(
      environment !== 'production',
      `the limiter is only enabled in production and ${baseURL} reports ` +
        `"${environment}", so there is no limit here to hit`,
    );

    /*
     * A ceiling, so a limiter that is switched off fails this test in a
     * few seconds instead of posting requests until the job times out.
     * Twenty past the configured maximum is enough to be certain: if the
     * allowance really is `configuredMax`, the very next request after it
     * must be refused.
     */
    const ceiling = configuredMax + 20;
    let refusedAt: number | null = null;
    let lastStatus = 0;

    for (let attempt = 1; attempt <= ceiling; attempt += 1) {
      const response = await request.post('/api/auth/sign-in/magic-link', {
        /*
         * A unique address every time. This is the point of the test: the
         * limit is per IP, NOT per address, so changing the address must
         * not buy another allowance. If someone ever "fixes" the limiter
         * to key on the email instead, this loop runs to its ceiling and
         * the test fails — which is the correct outcome, because the
         * comment in auth.ts would then be describing something else.
         */
        data: {
          email: `rate-limit-${attempt}-${Date.now()}@example.test`,
          callbackURL: '/account',
        },
        failOnStatusCode: false,
      });

      lastStatus = response.status();

      if (lastStatus === 429) {
        refusedAt = attempt;
        const body = await response.text();
        expect(body).toMatch(/too many requests/i);
        break;
      }
    }

    expect(
      refusedAt,
      `sent ${ceiling} magic-link requests from one address without being ` +
        `refused; the last reply was ${lastStatus}. Either the limiter is ` +
        'disabled in this container, or its bucket is no longer keyed on ' +
        'the client IP.',
    ).not.toBeNull();

    /*
     * The allowance should be spent at roughly the configured number, not
     * wildly past it. Not exact: the smoke tests earlier in this job touch
     * auth endpoints too, and the window is rolling, so the true remaining
     * budget at this moment is not knowable. Asserting "not more than the
     * configured maximum" is the strongest honest claim.
     */
    expect(refusedAt).toBeLessThanOrEqual(configuredMax + 1);
  });
});
