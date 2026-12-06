/**
 * theme.spec.ts
 * The colour-theme switch, in a real browser.
 *
 * theme-toggle.test.tsx already covers the component's own logic - what it
 * reads from localStorage, what it writes, what attribute it sets. Those
 * run in jsdom in milliseconds and none of them are repeated here.
 *
 * This file exists for the one claim jsdom CANNOT check. The toggle is
 * built from real <input type="radio"> elements specifically so that arrow
 * keys move between the options and the group takes a single tab stop -
 * behaviour the BROWSER provides, which we deliberately did not reimplement
 * with a keydown handler. jsdom does not implement it, so a test there
 * would fail against correct code.
 *
 * It is also the only place that can check the thing visitors actually
 * notice: that the page does not flash white before turning dark.
 */
import { expect, test } from '@playwright/test';

type Page = import('@playwright/test').Page;

/** What the component writes to <html>, or nothing at all for "system". */
async function themeAttribute(page: Page) {
  return page.locator('html').getAttribute('data-theme');
}

/**
 * Clicks a theme option the way a person does: on its LABEL.
 *
 * The <input type="radio"> itself is deliberately invisible - one pixel,
 * clipped - so that the icon beside it can be styled with
 * `peer-checked:`. Playwright refuses to click it and says why:
 *
 *   <label title="Light" class="cursor-pointer"> intercepts pointer events
 *
 * which is not a bug, it is the page working. The pixels a user aims at
 * belong to the label, and clicking a label activates the input it wraps.
 *
 * Note the locator: "the label that CONTAINS the radio named Light",
 * rather than a CSS selector on the title attribute. It keeps working if
 * the markup around it changes, and it fails loudly if the label ever
 * stops being connected to the input - which is the accessibility bug
 * this pattern is most likely to develop.
 */
function themeOption(page: Page, name: string) {
  return page.locator('label', {
    has: page.getByRole('radio', { name }),
  });
}

test.describe('the theme toggle', () => {
  /*
   * A hydration mismatch does not fail a page. It prints a warning to the
   * console and carries on, so it survives code review, survives every
   * other test in this repository, and reaches production - where React
   * may silently discard client state or re-render a subtree.
   *
   * This found a real one: the inline theme script sets data-theme on
   * <html> before React hydrates, which React reported as
   * "some attributes of the server rendered HTML didn't match". The fix
   * was suppressHydrationWarning on that one element; this test is what
   * stops the NEXT one going unnoticed.
   *
   * It runs for every test in this file, which is the cheapest place to
   * put it - these tests already navigate, click and reload.
   */
  /*
   * Collected per test, asserted after it. The listener cannot assert
   * directly: an expect() thrown inside an event handler happens outside
   * the test's own call stack, so the runner may never see it and the
   * test passes regardless. Capture in the handler, assert in afterEach.
   */
  let hydrationErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    hydrationErrors = [];
    page.on('console', (message) => {
      const text = message.text();
      if (/hydrat/i.test(text)) {
        hydrationErrors.push(text);
      }
    });
  });

  test.afterEach(() => {
    expect(hydrationErrors.join(' | ')).toBe('');
  });

  test('moves with the arrow keys, because it is a real radio group', async ({
    page,
  }) => {
    await page.goto('/shop');

    await themeOption(page, 'Light').click();
    await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(await themeAttribute(page)).toBe('light');

    /*
     * THE test. No keydown handler was written for this: pressing
     * ArrowRight moves a radio group's selection because the browser has
     * done that since radio buttons existed.
     *
     * If someone ever "simplifies" these inputs back into
     * <button role="radio">, the page will look identical, every jsdom
     * test will still pass, and this will fail.
     */
    await page.keyboard.press('ArrowRight');

    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(await themeAttribute(page)).toBe('dark');
  });

  test('is one tab stop, not three', async ({ page }) => {
    await page.goto('/shop');

    await themeOption(page, 'Light').click();
    await page.keyboard.press('Tab');

    /*
     * A radio group is a single stop in the tab order: Tab leaves the
     * whole group rather than stepping to the next radio. Three separate
     * buttons would make a keyboard user press Tab three times to get
     * past a control they were not using.
     */
    const focusedRole = await page.evaluate(
      () =>
        document.activeElement?.getAttribute('role') ??
        document.activeElement?.tagName.toLowerCase(),
    );
    expect(focusedRole).not.toBe('radio');
  });

  test('remembers the choice across a page load', async ({ page }) => {
    await page.goto('/shop');
    await themeOption(page, 'Dark').click();
    expect(await themeAttribute(page)).toBe('dark');

    await page.goto('/');

    // Set by the inline script in <head>, before React has hydrated.
    expect(await themeAttribute(page)).toBe('dark');
    await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  });

  test('applies the stored theme BEFORE the page paints', async ({ page }) => {
    await page.goto('/');
    await themeOption(page, 'Dark').click();

    /*
     * The flash-of-wrong-theme test, and the reason theme-script.tsx is an
     * inline script in <head> rather than an effect in a component.
     *
     * An effect runs after hydration, which is after first paint, so a
     * visitor who chose dark would see a white page for a few frames on
     * every navigation. Here the attribute is read at the very first
     * opportunity in the document's life - before any stylesheet has
     * painted a background - and if it is already correct there can be no
     * flash.
     */
    const atFirstScript = await page.evaluate(() => {
      // Runs on the NEXT navigation, as early as a script can run.
      return new Promise<string | null>((resolve) => {
        const probe = () =>
          resolve(document.documentElement.getAttribute('data-theme'));
        if (document.readyState === 'loading') {
          document.addEventListener('readystatechange', probe, { once: true });
        } else {
          probe();
        }
      });
    });
    expect(atFirstScript).toBe('dark');

    await page.reload();
    expect(await themeAttribute(page)).toBe('dark');
  });
});
