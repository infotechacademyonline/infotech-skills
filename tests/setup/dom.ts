/**
 * tests/setup/dom.ts
 * Runs before every DOM test file.
 * Read by: the `dom` project in vitest.config.mts.
 *
 * Two jobs.
 *
 * 1. EXTRA MATCHERS. jest-dom adds assertions that describe what a user
 *    would notice - `toBeVisible`, `toHaveAccessibleName`, `toBeDisabled` -
 *    instead of poking at properties. The difference is the failure
 *    message: "expected element to be visible" tells you what broke;
 *    "expected false to be true" does not.
 *
 * 2. CLEANUP. Testing Library mounts into a container attached to
 *    document.body. jsdom gives one document per FILE, not per test, so
 *    without this every test leaves its markup behind and the second test
 *    that renders a button finds two of them. The error - "found multiple
 *    elements" - points at the test that is working correctly rather than
 *    the one that failed to tidy up, which is a miserable hour.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});
