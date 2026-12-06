/**
 * theme-toggle.test.tsx
 * Tests for the light / dark / system switch in the header.
 *
 * This component is worth testing because it has STATE and SIDE EFFECTS:
 * it reads localStorage on mount, writes it on change, and sets an
 * attribute on <html> that the whole stylesheet keys off. Three places to
 * get out of step with each other.
 *
 * What is deliberately NOT tested here
 * ------------------------------------
 * Arrow-key navigation between the radios. jsdom implements the DOM, not
 * a browser's input behaviour: it does not move a radio group's selection
 * on ArrowRight, so a test asserting that would fail against a component
 * that works perfectly in Chrome - or worse, pass once someone "fixed" it
 * with a keydown handler that real browsers do not need.
 *
 * That behaviour belongs in the Playwright suite, in a real browser.
 * Knowing which tool can answer which question is most of the skill:
 * jsdom is fast and tests YOUR logic, a real browser is slow and tests
 * the PLATFORM's.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeToggle } from './theme-toggle';

/*
 * jsdom gives one document per FILE, and <html> is shared by every test in
 * it. A test that sets data-theme="dark" would leave it set for the next
 * one, so the next test passes or fails depending on its position in the
 * file - the hardest kind of flake to read. Same for localStorage.
 */
beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('ThemeToggle', () => {
  it('is a radio group with one option per theme', async () => {
    render(<ThemeToggle />);

    // findBy*, not getBy*: the component renders a placeholder until it has
    // mounted, so the real control appears one tick later. See the
    // `mounted` guard in the component and the test below it.
    const radios = await screen.findAllByRole('radio');
    expect(radios).toHaveLength(3);

    expect(
      screen.getByRole('group', { name: 'Colour theme' }),
    ).toBeInTheDocument();
  });

  it('names each option for a screen reader', async () => {
    render(<ThemeToggle />);

    for (const name of ['Light', 'Dark', 'System']) {
      expect(await screen.findByRole('radio', { name })).toBeInTheDocument();
    }
  });

  it('starts on System when nothing has been chosen', async () => {
    render(<ThemeToggle />);

    expect(await screen.findByRole('radio', { name: 'System' })).toBeChecked();
    // Nothing chosen means nothing imposed: no attribute at all, so the
    // stylesheet falls through to prefers-color-scheme.
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });

  it('restores the choice from a previous visit', async () => {
    localStorage.setItem('isk-theme', 'dark');
    render(<ThemeToggle />);

    expect(await screen.findByRole('radio', { name: 'Dark' })).toBeChecked();
  });

  it('ignores a stored value that is not a theme', async () => {
    // localStorage is editable by anyone with devtools, and survives a
    // deploy that renames a value. Unrecognised input falls back rather
    // than setting data-theme="banana" and breaking every colour.
    localStorage.setItem('isk-theme', 'banana');
    render(<ThemeToggle />);

    expect(await screen.findByRole('radio', { name: 'System' })).toBeChecked();
  });

  it('applies dark and remembers it', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    await user.click(await screen.findByRole('radio', { name: 'Dark' }));

    // All three must agree, which is the whole point of the component.
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(localStorage.getItem('isk-theme')).toBe('dark');
  });

  it('REMOVES the attribute when going back to System', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    await user.click(await screen.findByRole('radio', { name: 'Dark' }));
    await user.click(screen.getByRole('radio', { name: 'System' }));

    /*
     * The subtle one, and the reason this test is spelled out.
     *
     * "System" is not a third colour - it is the ABSENCE of a choice. The
     * tempting implementation sets data-theme="system", which matches
     * neither CSS rule, so the page silently keeps whatever it had. The
     * attribute has to go away for prefers-color-scheme to take over.
     */
    expect(document.documentElement).not.toHaveAttribute('data-theme');
    // But the CHOICE is still remembered, so the next visit does not
    // reset to system by accident.
    expect(localStorage.getItem('isk-theme')).toBe('system');
  });

  it('keeps exactly one option selected', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    await user.click(await screen.findByRole('radio', { name: 'Light' }));
    await user.click(screen.getByRole('radio', { name: 'Dark' }));

    const checked = screen
      .getAllByRole('radio')
      .filter((radio) => (radio as HTMLInputElement).checked);
    expect(checked).toHaveLength(1);
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });
});
