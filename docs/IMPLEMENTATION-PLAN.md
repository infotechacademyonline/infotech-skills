# Infotech Skills — Implementation Plan

Derived from **Infotech Skills — Digital Products Store: Build Blueprint** (26 Nov 2026, 49 pages).

This is the working plan. Each step is small enough to finish, test, and commit on its own.
We do not move to the next step until the current one runs and is committed.

## Decisions locked in

| Decision       | Choice                                     | Why                                                                        |
| -------------- | ------------------------------------------ | -------------------------------------------------------------------------- |
| Hosting target | Docker-local, AWS-ready (§19)              | Same container on laptop, staging and prod. Teaches environments properly. |
| Code location  | `C:\Users\abdul\Documents\infotech-skills` | —                                                                          |
| Language       | TypeScript, strict                         | One language from database to browser                                      |
| Framework      | Next.js App Router                         | Server rendering, SEO, API in one project                                  |
| Database       | PostgreSQL 17 (Docker locally, RDS later)  | Relational data: orders, entitlements                                      |
| ORM            | Drizzle                                    | Type-safe SQL, migrations in git                                           |
| Payments       | Stripe Checkout + Billing                  | Never touch card numbers                                                   |
| File storage   | S3-compatible, private bucket              | Workbook PDFs must never be public                                         |
| Auth           | Better Auth                                | Magic link, Google, roles, 2FA                                             |

## The core idea to keep in your head

Everything in this app resolves to one question: **"is this person entitled to this product?"**

An _entitlement_ is one database row meaning _"user X may access product Y, because of
order/subscription Z, until date D, with access level `download` or `read_online`."_

- Buy a workbook → entitlement with `access = download`, `ends_at = null` (forever)
- Join membership → entitlements with `access = read_online`, `ends_at = period end`

Downloads, the web reader and (later) video playback all check that one table. Nothing else.

## Phases

### Phase 0 — Foundations (we are here)

| Step | What                                              | Teaches                                    |
| ---- | ------------------------------------------------- | ------------------------------------------ |
| 0.1  | Repo, `.gitignore`, `.editorconfig`, plan doc     | Git hygiene, why ignore files matter       |
| 0.2  | Next.js + TypeScript strict + Tailwind 4 scaffold | How a modern web app is wired together     |
| 0.3  | Design tokens from blueprint §3, light + dark     | CSS variables, design systems              |
| 0.4  | Biome (lint + format), Husky pre-commit hook      | Automated code quality gates               |
| 0.5  | Vitest + first unit tests                         | Why tests exist, the testing pyramid       |
| 0.6  | Docker Compose: Postgres, Valkey, Mailpit         | Containers, services, networking, volumes  |
| 0.7  | Typed env vars with Zod                           | Fail at boot, not at 2am                   |
| 0.8  | GitHub Actions CI                                 | Continuous Integration from the first week |

### Phase 1 — Catalogue (read-only store)

| Step | What                                                                                |
| ---- | ----------------------------------------------------------------------------------- |
| 1.1  | Drizzle schema: `tracks`, `products`, `prices`, `product_media`, `product_versions` |
| 1.2  | First migration, run it against Docker Postgres                                     |
| 1.3  | Seed script: 6 tracks, 19 workbooks, 2 plans, 3 test users                          |
| 1.4  | Repository + service layers for the catalogue                                       |
| 1.5  | Design-system components: Button, Card, Badge, PriceTag, ProductCard                |
| 1.6  | `/shop` grid with filters, `/workbooks/[slug]` product page                         |
| 1.7  | All 5 screen states (loading, empty, error, offline, success)                       |
| 1.8  | Component + integration tests, Playwright first E2E ✅                              |

### Phase 2 — Accounts and access

| Step | What                                                                                     |
| ---- | ---------------------------------------------------------------------------------------- |
| 2.1  | Better Auth: `users`/`sessions`/`accounts`/`verifications`, magic link, roles, guards ✅ |
| 2.2  | Email + password: sign-up, confirmation, reset, breached-password check ✅               |
| 2.2b | Google sign-in, dormant until OAuth credentials are set ✅                               |
| 2.3  | `entitlements` table and `requireEntitlement()` ✅                                       |
| 2.4  | `/account/library`, orders list, session management                                      |

### Phase 3 — Money

Stripe Checkout session creation, the `orders` lifecycle, webhook endpoint with signature
verification and idempotency, entitlement creation, success-page polling.

### Phase 4 — Delivery

Private bucket adapter, access-checked download route, 5-minute signed URLs, PDF stamping
job, download limits, secure web reader (page images, never the PDF).

### Phase 5 — Admin, hardening, launch

Admin panel, audit log, security headers, rate limits, accessibility pass, Lighthouse budget,
Terraform + ECS, staging, launch checklist from blueprint §18.

## Working rules (blueprint §14)

- A file does one job; aim under 150 lines, split over 250
- A function aims under 40 lines; if you need "and" to describe it, split it
- Pages in `app/` only fetch data and render — logic lives in `features/*/server`
- No feature imports another feature's internals, only its `index.ts`
- Money is always whole cents in an integer, never a decimal
- Every file opens with a comment saying what it is and who calls it
- Errors use one `AppError` class with codes like `ISK-DL-403`
- Prices are read from our database, never trusted from the browser

## Status log

| Date       | Step    | Note                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-11-27 | 0.1     | Repo created, plan written                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-12-03 | 0.2–0.3 | Next.js + TypeScript + Tailwind scaffold, design tokens, light/dark verified. Commit d7c551e                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 2026-12-04 | 0.4     | Biome 2.6.10, Husky pre-commit hook, lint-staged. Hook verified to reject a bad commit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-12-04 | 0.5     | Vitest 5.1.2, src/lib/money.ts with 40 tests and 100% line coverage. Pre-push hook added                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-12-04 | 0.6     | Docker Compose: Postgres 17.8, Valkey 9.0, Mailpit 1.28. All verified, volume persistence tested                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-12-04 | 0.7     | Zod 4.6.7 env validation, server/client split, live-key guard, /api/health. 66 tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-12-04 | 0.8     | GitHub Actions CI: 4 jobs, Postgres/Valkey service containers, gitleaks. Fixed a build-breaking env bug it exposed. 68 tests. **Phase 0 complete**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-12-04 | 1.1–1.2 | Drizzle 0.45.4 schema: tracks, products, product_tracks, product_versions, product_media, prices. First migration applied to Docker Postgres and verified with 12 checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-12-04 | 1.3     | Seed script: 6 tracks, 19 workbooks, 19 track links, 18 prices. Idempotent across 3 runs. Totals cross-checked against blueprint section 4 ($427.00)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2026-12-04 | 1.4     | Catalog repository + service + public index. 29 tests (9 unit, 20 integration against real Postgres). 97 tests overall. CI test job now runs migrations first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2026-12-04 | 1.5–1.7 | Design system (Button, Card, Badge, TrackChip, PriceTag, ProductCard), /shop with filters, search, sort and paging, /workbooks/[slug]. Track colours settled: 30 contrast checks, 0 below 4.5:1. 105 tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 2026-12-04 | 1.6     | Site header with skip link, footer, (store) route group layout, real home page. Production build: 19 workbook pages prerendered, / static, /shop dynamic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-12-04 | 1.5–1.6 | **Visual redesign.** Real logo, brand palette sampled from it, shadcn/ui, canvas hero, generated workbook covers, light/dark/system theme toggle. Rebuilt home, /shop and /workbooks/[slug]. Contrast re-measured in both themes: 0 failures. 108 tests, production build green                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-12-05 | 0.6/0.8 | **Production image and the container gate.** Multi-stage Dockerfile (digest-pinned, non-root, standalone, 329 MB), prod-like compose profile, fifth CI job that builds the image and smoke-tests the running container. Catalogue pages moved off build-time prerendering; env now validated at server start via instrumentation.ts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-12-08 | CI      | **The E2E suite is green against the production image: 49 passed, 0 failed, 0 flaky, 39.9s.** Took three passes, because Better Auth has TWO rate-limit rules and the first fix only covered one. The plugin's magic-link rule is 5 per 60s; the built-in rule is `/sign-in*`, `/sign-up*`, `/change-password*`, `/change-email*` at **3 per 10 seconds** - and the reset test signs in or up four times within a few seconds by design. Both are now env-overridable with upstream defaults intact (5 and 3), raised only for the CI container via `customRules`, each logging a boot warning when widened. Two bugs of my own on the way: the new limiter spec was named `zz-` to run last, but alphabetical order is order WITHIN a project - it ran at the end of chromium and starved mobile, so it now has its own project with `dependencies`; and the pre-commit hook had stopped working entirely because **pnpm blocks reading stdin when stdin is a pipe**, which a git hook's always is, so every `pnpm exec` in it hung forever (lint-staged never ran at all; `pnpm run` was unaffected, which is why pre-push kept working and hid it). **One real product bug found:** a 429 on sign-in fell through to the generic branch, so a rate-limited person was told their correct password did not match an account - the exact wrong advice, since the next step is resetting a password that was never wrong. 296 unit/component tests                                                                                                                                                                                                                                                                                                                                                                                         |
| 2026-12-08 | CI      | **CI reached 4 of 5 jobs green, and the container gate ran for the first time.** The image built, booted, served real pages, 404'd a bad slug, redirected `/account`, and refused to start with a broken environment - all firsts. Then 44 E2E passed and 3 failed, on 429s. Diagnosis took a wrong turn worth recording: the container logs showed no rate limiting at all, which looked like exoneration; the Playwright report artifact showed the browser sitting on a page reading `{"message":"Too many requests. Please try again later."}`. The server does not log 429s. Cause, read out of the library rather than remembered: Better Auth sets `enabled: options.rateLimit?.enabled ?? isProduction`, so the limiter is OFF against `pnpm dev` and ON in the container - the suite had never once met it; and it keys buckets on IP and path (`createRateLimitKey(ip ?? NO_TRUSTED_IP_KEY, path)`), not on the email, so all 44 tests shared one allowance, with request-and-click spending two each. Fixed by making the limit an env variable that defaults to the shipped 5, raised to 120 only for the CI container - bending the test environment, not the control. Also found: the comment on that setting claimed "five per address", which is wrong in a way that matters (everyone behind one NAT shares it), and no `advanced.ipAddress.trustedProxies` is configured, which behind a CloudFront-plus-ALB chain would collapse every visitor into a single shared bucket. 292 unit/component tests                                                                                                                                                                                                                                                                                                                    |
| 2026-12-08 | 2.3     | **The paywall: `entitlements` table, `accessAtLeast()` and `requireEntitlement()`.** One row per person per product per access level, where `download` outranks `read_online`, so a buyer can do both and a member can only read. Four constraints do the work the application would otherwise get wrong: a **partial** unique index on `(user_id, product_id, access) where revoked_at is null`, which makes a retried Stripe webhook idempotent while still letting someone who was refunded in March buy again in June; a check that `ends_at > created_at`; `on delete cascade` from users (an entitlement is live permission, not history - erasure must not be blocked) against `restrict` from products (a workbook with buyers cannot be deleted out from under them); and revocation as a `revoked_at` stamp rather than a DELETE, because a chargeback is argued from the date. Expiry is `ends_at > now()` in **SQL**, not a JavaScript `Date` comparison: two machines mean two clocks, and a paywall that disagrees with itself cannot be reproduced. A consequence of the check constraint worth knowing: an already-expired row is impossible to insert through the service, so the lapsed-member fixture has to be backdated the way a real one is - created ten days ago, ended yesterday. `requireEntitlement()` redirects when nobody is signed in and 404s when someone is signed in but unentitled; the 404 is marked in the code as the line to change first, because a 404 shown to a paying customer is a support ticket, not a paywall. Verified by mutation rather than assertion alone: dropping the `ends_at` half fails 3 tests, levelling the two ranks fails 4, turning `>=` into `>` fails 8, and removing `targetWhere` fails 16 on Postgres refusing the `ON CONFLICT`. 58 entitlement tests, 354 in all |
| 2026-12-08 | Design  | **Six WebGL track scenes, the supplied lockup, and a split-panel sign-in.** The track grid was six flat cards that said each track's name twice (chip and heading); it is now one small three.js scene per track - a faceted shell for Cybersecurity, stacked containers for Cloud, bars for Data, a torus knot for Programming, a node cage for Networking, climbing steps for Career. three.js is 904 KB and the grid sits below the fold, so it is behind four gates: WebGL support, not reduced-motion, an IntersectionObserver, then `next/dynamic`. Verified rather than assumed - the chunk appears only in the route's `react-loadable-manifest` and is absent from `build-manifest.json`, and at scroll 0 the cards hold zero canvases and a CSS fallback. Colours are resolved from the live CSS custom properties through a probe element, so the scenes follow the theme instead of duplicating six hex pairs. The logo is now the supplied lockup rather than the mark plus a re-set wordmark; the old comment's 2.3:1 contrast claim was wrong (measured #0074d6 at 3.98:1 on navy, and WCAG exempts logotypes anyway), but the swap exposed a genuine bug - the footer's `flex flex-col` was stretching the image to 384x28 against a true 5.33 aspect, fixed with `self-start`. `alt` is no longer empty, because the words are now pixels. Sign-in and sign-up moved to a split panel: brand half with the network canvas and three claims that are all true today, form half untouched, panel hidden below `lg` so a phone gets the form first. A new pure `track-shapes.ts` keeps the mapping testable, and its own test immediately caught a prototype-chain bug - `SHAPE_BY_TOKEN['toString']` is a function, so `?? 'knot'` never fired. 364 unit tests, 48 E2E                                                      |
| 2026-12-07 | CI      | **CI ran for the first time since 2026-12-04, and found two real bugs.** Every push since then had been refused in 3-4s by an account-level billing lock, so the `Production build`, `Container image` and `Secret scan` jobs had never once executed. Moving the repository to `infotechacademyonline` cleared it. The first real run: Tests and Secret scan green; `Lint and types` failed on `tsc` not knowing what a `.png` import is, because the declaration comes from the GENERATED, gitignored `next-env.d.ts` - so typecheck passed on every developer machine and could never have passed on a clean clone (fixed by committing `types/next-assets.d.ts`); `Production build` and `Container image` both died prerendering `/forgot-password`, the one page in the (store) group left static, because the shared `SiteHeader` awaits `getTracks()` - so the build needed a database, which `docker build` has no route to (fixed with `force-dynamic`, the rule the rest of the group already followed). Both reproduced locally first, both mutation-tested. Neither was findable with CI switched off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-12-07 | 2.2b    | **Google sign-in is built and switched off.** Provider, button and account-linking rules all in place; the button appears only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set, and half a pair refuses to start. Verified short of Google itself: with probe credentials the app produces a real `accounts.google.com` authorization URL with PKCE (S256), a CSRF `state` and minimal scopes (`email profile openid`); without them the endpoint 404s and no button renders. **A real round trip through Google's consent screen has not been tested — that needs credentials only you can create.** 281 unit/component tests, 48 E2E                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-12-07 | 2.2     | **Passwords work.** Sign-up with email confirmation, password sign-in, forgot/reset, all four forms on shared field components. Breached-password check live against HIBP (k-anonymity, fails closed). Found and fixed three real bugs the tests had missed: a "we sent it to X" claim for addresses with no account, a post-reset redirect to `/account` that only looked right because of the five-minute cookie cache, and that same cache letting a revoked session keep a protected page. 256 unit/component tests, 45 E2E (full suite green twice, no flakes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 2026-12-06 | 2.1     | **Sign-in works.** Better Auth 1.7.29 on four hand-written tables, magic links through Mailpit (hashed tokens, 15 min, single use), five roles with `requireUser()` / `requireRole()`, session-aware header that keeps the catalogue cacheable, `/sign-in` and `/account`. 210 tests, coverage 94.35%, 7 new E2E tests signing in through a real email                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2026-12-06 | 1.8     | **Component and E2E tests. Phase 1 complete.** Vitest split into node/jsdom projects (.test.ts vs .test.tsx), 22 component tests, Playwright with 12 tests x 2 viewports run against the production CONTAINER in CI. Each new test proved to fail before it passed. 130 tests, coverage 93.75%                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### Known deviations

- Sign-in is magic link OR password. Blueprint section 11 lists Google
  too, and it is now its own step (2.2b) rather than part of 2.2: it needs
  OAuth credentials from a Google Cloud project, which is setup work
  outside the codebase, and bundling it with the password flow would have
  held that flow back for a reason unrelated to it.
- **Google sign-in is wired but unverified end to end.** Everything on our
  side is tested: the provider is registered only when both credentials are
  present, the authorization URL is correct, and the switched-off state
  404s rather than offering a dead button. What has NOT happened is a real
  sign-in through Google's consent screen, because that needs an OAuth
  client from a Google Cloud project. Until somebody does that, treat the
  feature as unproven rather than working.
- **The OAuth callback URL comes from `BETTER_AUTH_URL`, not the request.**
  Confirmed by running the app on port 3100 with `BETTER_AUTH_URL` still
  set to `:3000`: the `redirect_uri` sent to Google said `:3000`. That is
  the secure choice — deriving it from the Host header would let anyone who
  can set that header point our callback at their own site — but it means
  `BETTER_AUTH_URL` must be the real origin in production or every Google
  sign-in fails with `redirect_uri_mismatch`. The URI registered with
  Google must match it character for character.
- Account linking is left on Better Auth's defaults, and those defaults are
  the security property: implicit linking requires the provider's
  `email_verified` claim AND (`requireLocalEmailVerified`, default true)
  that our own row is confirmed. Together they block the takeover where an
  attacker pre-registers an unconfirmed account at a victim's address and
  waits for the victim to sign in with Google. Google is deliberately NOT
  in `trustedProviders`: trusting a provider skips the verification gate,
  and Google passes that gate honestly, so adding it would remove a
  safeguard for nothing. All three are pinned by tests, because a default
  is someone else's decision and can change in a minor release.
- `encryptOAuthTokens: true`, which is not the default. Google's access and
  refresh tokens would otherwise sit in the `accounts` table as readable
  text. We never call a Google API and have no use for them — but a refresh
  token is a long-lived key to somebody's Google account, not just to ours,
  and a leak of our database should not escalate into a leak of their mail.
  Note the consequence: rotating `BETTER_AUTH_SECRET` makes stored tokens
  unreadable. Acceptable here precisely because we do not use them.
- There is no Google logo on the button. Their brand guidelines are
  specific about the mark's colours, proportions and clear space, and a
  hand-drawn approximation is both a trademark problem and worse-looking
  than text. Shipping the real asset is a small follow-up.
- **The breached-password check fails closed, and that makes sign-up
  depend on a third party.** If `api.pwnedpasswords.com` is slow or
  refusing, nobody can create an account or reset a password — they see
  "Failed to check password. Please try again later." This is the right
  default (accepting an unchecked password would defeat the point of
  checking) but it is a real availability risk, and the plugin exposes no
  timeout, retry or custom-fetch option to soften it. It was observed
  twice: once as a 36-second cold DNS/TLS handshake, once as what looked
  like rate limiting when the E2E suite ran the flow twice over. Before
  launch this wants either a short retry around the check or an explicit
  decision to accept the outage.
- **Reset tokens are stored in plaintext.** Magic-link tokens are hashed,
  but Better Auth stores the reset token as the `identifier` of its
  `verifications` row: `reset-password:<raw token>`. Confirmed by query.
  A database leak therefore hands over every unexpired reset token, each
  of which is an account takeover. Bounded by a one-hour expiry and
  single use, and not something our code can change without replacing the
  endpoint — recorded so the decision is a decision.
- `getCurrentUser()` passes `disableCookieCache: true`, so every
  server-side session read costs a database query. Better Auth's
  five-minute signed cookie copy cannot be revoked — deleting the session
  row does not reach into somebody's browser — so a revoked session kept
  working for up to five minutes, which is exactly the window a password
  reset is supposed to close. An attempt to pay the query only in the
  guards produced a redirect loop (`/account` read the database and sent
  you to `/sign-in`, which read the cache and sent you back), so there is
  one authoritative answer on the server. The cache still serves the
  header, which asks from the browser and may safely be stale.
- The reset form calls `signOut()` before navigating, to clear this
  browser's cached session copy. Its failure is ignored: the reset has
  already deleted every session, so there may be nothing to revoke.
- The password E2E spec runs on chromium only (`testIgnore` on the mobile
  project). It asserts server behaviour, not layout, so a second run at
  phone width proves nothing while doubling the requests to a
  rate-limited third party.
- Playwright now retries once locally as well as in CI, and local workers
  are capped at 4 rather than Playwright's default of half the cores.
  Seven browsers against one `next dev` — which compiles each route on
  first request — produced ten failures in a 52-test run where every spec
  passed alone.
- The `/reset-password` page's `<title>` says "Choose a new password" even
  when the body says the link is dead, because the metadata is static
  while the heading depends on the token. Cosmetic; a `generateMetadata`
  that reads the search params would fix it.
- The auth tables are hand-written rather than generated by Better Auth's
  CLI. The generated file uses text primary keys, `timestamp` without a
  timezone and no triggers — four tables that look nothing like the six
  already here. The cost is that the TypeScript property names are not
  ours to choose: the Drizzle adapter looks up `user.emailVerified` by
  that exact name. The library re-checks them at startup, so a mistake
  surfaces as a clear error rather than a missing session.
- `advanced.database.generateId: false`, so Postgres fills auth ids from
  `uuidv7()` like every other table. Better Auth would otherwise insert a
  random 32-character string into a `uuid` column.
- `users` has no `deleted_at`, unlike `products`. Soft delete only works
  if every query filters on it, and the queries against this table are
  inside Better Auth where no `where` can be added — a row marked deleted
  would still sign in. Real account deletion is phase 5.
- The header's account corner is a CLIENT component that fetches the
  session, not a server component that reads the cookie. Reading cookies
  on the server would make every page dynamic, and the header is on every
  page — which would cost the static rendering that blueprint section 16
  asks for on the home page, the shop and all nineteen product pages.
  Verified in the production build: `/workbooks/[slug]` is still `●` SSG
  after the change. The cost is a brief moment with the corner empty,
  held open by a fixed-width placeholder so nothing moves.
- A magic-link failure redirects to `/sign-in?error=...` and shows ONE
  message for every cause. Used, expired and forged are indistinguishable
  to an honest visitor, and naming which one happened would tell someone
  probing the site whether a token they guessed ever existed.
- The sign-in form shows the same message whether or not an account
  exists. "No account with that email" is a free tool for working out who
  has an account on a site people buy certification material from.
- `input: false` on the `role` field. Without it the public sign-up
  endpoint would accept `{"email": "...", "role": "owner"}` and store it.
  Roles are changed only by code that writes to the database directly.
- Rate limiting on the magic-link endpoint is Better Auth's own in-memory
  limiter (5 per minute per address), so it counts per container and
  resets on deploy. Blueprint section 17 calls for Upstash, which lands
  with the other rate limits.
- `vitest.config.mts` aliases `server-only` to an empty stub. The real
  package throws on import by design, which is how it stops server code
  reaching a client bundle; Next swaps it for an empty module when
  building the server, and Vitest is neither, so without the alias every
  test of a server module died on load with an error about Client
  Components. Nothing is weakened — the guard protects the browser
  bundle, and test files are never in one.
- `isUserRole` uses `Object.hasOwn`, not `role in RANK`. `in` walks the
  prototype chain, so `isUserRole('toString')` returned true until a test
  asked it to. Nothing was actually let through — comparing a function to
  a number is NaN — but a type guard that lies is a bug waiting for its
  second caller.
- Two E2E tests failed once in a 38-test run across both browser projects
  and passed in every smaller run since, including a full repeat. The
  likeliest cause is the DEV server compiling a route on demand under
  parallel load, exceeding a 5s assertion timeout; CI runs the suite
  against the production container with one worker, where no compilation
  happens. Recorded rather than explained away — if it recurs, that is
  the first hypothesis to test.
- `auth.test.ts` raises its own timeout to 30s. The first test in the
  file pays to load better-auth from cold, which takes about five
  seconds, so it failed on the 5s default while four identical tests
  passed — a result that looks like flakiness and is a cold start.

- The E2E base URL is `localhost`, never `127.0.0.1`. The Next DEV server
  binds its hot-reload WebSocket to the origin: served over 127.0.0.1 the
  handshake failed, the dev runtime never finished booting, and React never
  HYDRATED - every page rendered correctly and nothing was interactive.
  Four theme tests failed against a component that was working. Worth
  remembering as a shape: server HTML right, nothing interactive, suspect
  hydration and read the console before the component.
- `<html>` carries `suppressHydrationWarning`, scoped to that element only.
  The inline theme script sets data-theme before React hydrates - which is
  the point of it - and the server cannot render a value that lives in the
  visitor's localStorage. A guard in tests/e2e/theme.spec.ts fails the
  build if any OTHER hydration warning appears.
- React logs "Encountered a script tag while rendering React component" for
  the inline theme script. Dev-only: it does not appear against the
  production container. The script only needs to run once per document
  load, which is exactly when it does run.

- The catalogue pages no longer prerender at build time. `/workbooks/[slug]`
  keeps a `generateStaticParams` that returns an EMPTY list — the function's
  presence is what puts the route in incremental-static mode (deleting it
  made the route fully dynamic, measured with `curl -I` showing `no-store`),
  while returning nothing keeps the Docker build hermetic. The home page is
  `force-dynamic` for the same reason: it has no dynamic segment, so there
  is nothing to cache against and Next would prerender it at build.
  Verified in the container: first hit `x-nextjs-cache: MISS`, then `HIT`.
  Two problems solved at once — the image builds with no database, and the
  catalogue is no longer frozen into the image at deploy time.
- The image is 329 MB. Most of that is the Node runtime; the application
  layers are small. A distroless or `node:24-slim` base would trim it, but
  musl/glibc differences are a real risk and the size is not hurting yet.

- `next build` is exempt from the production-only env guards. The build runs
  with NODE_ENV=production and prerenders pages that read the database, so
  the "no localhost database" and "secrets must be present" checks fired on
  every build — making `pnpm build` impossible to run on a laptop or in CI.
  A gate nobody can run is not a gate. The checks now key off NEXT_PHASE and
  are enforced when the server actually starts; two tests pin the exemption
  to the build phase alone, and the live-Stripe-key guard is not exempt.
- `tracks` has no description column, so the /shop header composes its blurb
  from the track's name. Real per-track copy is editorial work and waits for
  the same decision as the product descriptions below.

- The seed covers tracks, products, track links and prices only. Blueprint
  section 10 also asks for 2 plans and 3 test users; those tables arrive with
  Better Auth (phase 2) and Stripe (phase 3), so seeding them now would mean
  inventing tables ahead of the features that define them.
- Product subtitles and descriptions are not seeded. Section 4 lists "who
  writes the product descriptions and makes cover mockups?" as an open
  question for the team; nineteen invented marketing promises would read as
  authoritative once in the database. Full-text search therefore indexes
  titles only until real copy exists.
- The six track colours are now SETTLED, as two shades each. The first
  attempt used one shade per track and failed 17 of 18 WCAG AA checks, for
  a structural reason: no single mid-tone is readable as text on both a
  near-white page and a navy one. The `-700` shades serve light mode, the
  `-400` shades dark. Measured across all five uses (text on page, text on
  chip, white on solid, and both dark-mode cases): 30 checks, none below
  4.5:1. The chip tint is 6% in light mode because at 12% the orange Career
  chip measured 4.17:1 against its own text.
- A track chip derives its tint and border from one `--track` custom
  property with `color-mix()`, so the six tracks cost three CSS rules
  rather than eighteen and a seventh track costs none.
- `colourToken` is validated against an allowlist before being written into
  a style attribute. It comes from the database, and React does not
  sanitise CSS custom property values, so a crafted token could otherwise
  inject CSS. Nothing but the seed writes that column today; the admin
  screen that will is on the roadmap, and by then this code will look
  finished. Tested in track-chip.test.ts, injection string included.
- Shop filters are links and a GET form, not client state. The grid ships
  no JavaScript, and every filtered view is a real, shareable, indexable
  URL. This is also why `shopHref` omits default values: `/shop` and
  `/shop?sort=popular&page=1` must not both exist.
- The product page's Buy button is disabled with a visible reason.
  Checkout is phase 3; a live-looking button that silently does nothing is
  worse than an honest one.
- Product descriptions still show a placeholder line rather than invented
  copy, for the reason recorded against step 1.3.
- The components have no rendering tests yet — there is no
  @testing-library/react in the project. Only `trackCssVar` is unit-tested,
  because it is the one component decision with a security consequence.
  Component and E2E tests are step 1.8.
- `tsx` was added as a dev dependency to run the seed. The project is
  CommonJS, so Node cannot run a `.ts` file that uses extensionless imports,
  and `node --experimental-strip-types` fails on them. Drizzle's own docs use
  tsx for the same reason.
- `prices.product_id` is NOT NULL for now. Blueprint section 10 also hangs
  prices off membership plans; when `plans` arrives in phase 3 this relaxes to
  nullable with a check that exactly one of product_id / plan_id is set.
- `uuidv7()` and `set_updated_at()` are hand-written in migration 0000.
  Drizzle Kit models tables, columns, indexes and constraints — not functions
  or triggers — so these live in SQL and are not in its snapshot. Postgres 18
  ships a built-in `uuidv7()`; on upgrade ours can be dropped without
  touching a table.
- `updated_at` is set from `now()`, the transaction timestamp, so rows changed
  in one transaction share a value. A verification that asserted
  `updated_at > created_at` inside a single transaction therefore failed
  wrongly; the trigger was proved in autocommit mode instead.
- Docker Desktop would not start (every `docker` call failed, WSL distro
  Stopped). Cause was a stale `sailor-ingest.sock` in
  `%LOCALAPPDATA%/Docker/run` left by a crash on 25 Nov that Docker could
  not rename aside; the socket files could not be deleted either. Fix was to
  rename the whole `run` directory, which Docker recreates. The error dialog
  offers "Reset to factory defaults" — that would have destroyed the db-data
  volume and was not used; both volumes survived.
- `src/styles/globals.css` is excluded from Biome: its CSS parser cannot yet
  read Tailwind 4 at-rules (`@theme`). Revisit when Biome supports them.
- `AGENTS.md` is generated by `next dev` on every run and is gitignored.
- Public pages live in a `(store)` route group, per the blueprint's folder
  layout. The parentheses keep it out of the URL, so `(store)/shop` still
  serves `/shop`; the point is a shared header and footer that a new page
  cannot forget to include. `/api` is outside the group and unaffected.
- The home page omits the animated network canvas, floating 3D covers,
  scroll-drawn learning path, reviews, FAQ and newsletter from blueprint
  section 11. The visual pieces are deferred because section 16 budgets
  the 3D hero as a lazy chunk loaded only on capable devices, which is
  worth doing properly. Reviews, FAQ and newsletter are omitted because
  they need real customers, agreed answers and a mailing list; inventing
  them would ship claims nobody approved.
- The header has no burger menu. Three links fit on a phone, and a drawer
  would mean a client component, a state hook and a focus trap in exchange
  for hiding navigation. Revisit when sign-in and membership land.
- The footer links to no legal pages because none exist. A link to a
  404 Terms page is worse than no link. Terms, privacy, refund policy and
  a contact address are required before launch (section 19).
- The footer's copyright year is a literal, not `new Date()`. A date
  computed during render can differ between server and browser across
  midnight or time zones, which React reports as a hydration mismatch.
- `git mv` of `src/app/workbooks` failed with "Permission denied" while
  `next dev` was watching the folder on Windows; moving the file rather
  than the directory worked. Afterwards `.next/types/validator.ts` still
  referenced the old path and broke `pnpm typecheck`; deleting
  `.next/types` and re-requesting a page regenerated it.
- **CI is blocked by a locked GitHub account, not by our code.** The pipeline
  is pushed and both workflows register as `active`, but GitHub reports:
  _"The job was not started because your account is locked due to a billing
  issue."_ Resolve at <https://github.com/settings/billing>. Until then no
  job runs, on public or private repos, so `ci.yml` remains unexecuted and
  unverified.
- How that was isolated, for future reference: a deliberately trivial
  nine-line probe workflow failed identically, which ruled out `ci.yml`.
  While the repo was private the only signal was `startup_failure` with
  `path: BuildFailed` and zero jobs; the readable annotation appeared only
  once runs could bind to a workflow.
- The repository was made **public** during that diagnosis. It did not fix
  CI. Nothing sensitive is committed (checked: no `.env`/key/cert file in
  any commit, no secret-shaped strings in any blob; the only credentials
  present are `isk_local_dev`, which unlocks a laptop-only database, and
  `isk_ci`, which unlocks a two-minute throwaway container). Revisit
  whether public is wanted before launch.
- `gitleaks` has not been run locally either (it runs as a container and
  Docker was down at the time). Its config was validated by parsing it and
  by testing the custom regex against real and fake Stripe keys, which is
  weaker evidence than running the tool. Confirm on the first CI run.
- The catalog integration tests need a real database. They read
  `DATABASE_URL` (from `.env.local` locally, from the job env in CI) and if
  it is absent they do not quietly skip — a guarded test fails with an
  explanation, because an integration suite that silently stops running is
  worse than one that is missing.
- The CI `test` job now runs `pnpm db:migrate` before the tests, since its
  service container starts with no tables. That incidentally tests the
  migrations against an empty database on every push, which no developer's
  machine reproduces. It is deliberately NOT seeded: the tests create their
  own fixtures, and a test that depends on seed content breaks whenever the
  catalogue copy changes.
- Integration-test fixtures are prefixed `zz-test-` under their own track,
  and every assertion is scoped to that track, so the 19 seeded workbooks
  can be present or absent without changing an expected number.
