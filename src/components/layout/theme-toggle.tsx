'use client';

import { cn } from 'cn';
/**
 * theme-toggle.tsx
 * Switches between light, dark and "follow my system".
 * Called by: the site header.
 *
 * This is one of the few genuine client components in the app: it reads
 * and writes localStorage and reacts to a click, none of which the server
 * can do. Everything else in the store renders on the server.
 *
 * How the theme actually applies
 * ------------------------------
 * It sets `data-theme` on <html>. tokens.css turns that into a
 * `color-scheme`, which flips every light-dark() colour at once. So this
 * component knows nothing about any colour - it writes one attribute.
 *
 * Three states, not two. A two-way toggle silently overrides the
 * preference someone set at the operating system level, and gives them no
 * way back to it.
 *
 * The flash of the wrong theme is handled in the layout by a tiny script
 * that runs before first paint; see theme-script.tsx.
 */
import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark' | 'system';

const OPTIONS: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

export function ThemeToggle({ onNavy = false }: { onNavy?: boolean }) {
  const [theme, setTheme] = useState<Theme>('system');
  /*
   * Rendered only after mounting. The server has no idea what the visitor
   * chose, so server and client markup would disagree on which button is
   * pressed - a hydration mismatch. Showing a same-sized placeholder
   * first keeps the header from shifting when the real control appears.
   */
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const stored = localStorage.getItem('isk-theme') as Theme | null;
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      setTheme(stored);
    }
  }, []);

  const apply = (next: Theme) => {
    setTheme(next);
    localStorage.setItem('isk-theme', next);
    const root = document.documentElement;
    if (next === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', next);
    }
  };

  if (!mounted) {
    return <div className="h-9 w-[6.75rem]" aria-hidden="true" />;
  }

  return (
    /*
     * A <fieldset> of real radio inputs, not three <button role="radio">.
     *
     * The first version used buttons with ARIA roles, and the linter was
     * right to object. A native radio group gives you keyboard behaviour
     * that ARIA alone does not: arrow keys move between the options, the
     * group takes ONE tab stop rather than three, and the selected option
     * is what Tab lands on when you come back. Writing that by hand means
     * a keydown handler, a roving tabIndex and a ref per option - and it
     * is already in the browser.
     *
     * The visual trick: the input is invisible but still focused and
     * clicked (`sr-only-isk`), and `peer-checked:` / `peer-focus-visible:`
     * style the <span> beside it. The label wraps both, so clicking the
     * icon checks the input.
     */
    <fieldset
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border p-0.5',
        onNavy
          ? 'border-white/20 bg-white/5'
          : 'border-border-default bg-bg-sunken',
      )}
    >
      {/* The group's accessible name. Visually hidden because the three
          icons already say what this is to anyone who can see them. */}
      <legend className="sr-only-isk">Colour theme</legend>

      {OPTIONS.map(({ value, label, Icon }) => (
        <label key={value} title={label} className="cursor-pointer">
          <input
            type="radio"
            name="isk-theme"
            value={value}
            checked={theme === value}
            onChange={() => apply(value)}
            className="peer sr-only-isk"
          />
          <span
            className={cn(
              'grid size-8 place-items-center rounded-full transition-colors duration-200',
              /* focus-visible on the INPUT, ring on the span beside it:
                 the focus indicator has to be on something visible. */
              'peer-focus-visible:ring-accent peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2',
              onNavy
                ? 'peer-focus-visible:ring-offset-navy-900 text-on-navy-subtle peer-checked:text-on-navy peer-checked:bg-white/20'
                : 'peer-focus-visible:ring-offset-bg text-fg-subtle peer-checked:bg-bg-raised peer-checked:text-fg peer-checked:shadow-sm',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {/* The option's own name, for a screen reader. The icon is
                decoration; this is the text the radio is announced with. */}
            <span className="sr-only-isk">{label}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
