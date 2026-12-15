'use client';
import { cn } from 'cn';
import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
const OPTIONS: { value: Theme; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];
export function ThemeToggle({ onNavy = false }: { onNavy?: boolean }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const stored = localStorage.getItem('isk-theme');
    if (stored === 'light' || stored === 'dark') setTheme(stored);
    else document.documentElement.setAttribute('data-theme', 'light');
  }, []);
  const apply = (next: Theme) => {
    setTheme(next);
    localStorage.setItem('isk-theme', next);
    document.documentElement.setAttribute('data-theme', next);
  };
  if (!mounted) return <div className="h-9 w-[4.5rem]" aria-hidden="true" />;
  return (
    <fieldset
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border p-0.5',
        onNavy
          ? 'border-white/20 bg-white/5'
          : 'border-border-default bg-bg-sunken',
      )}
    >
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
              'peer-focus-visible:ring-accent grid size-8 place-items-center rounded-full transition-colors duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2',
              onNavy
                ? 'peer-focus-visible:ring-offset-navy-900 text-on-navy-subtle peer-checked:text-on-navy peer-checked:bg-white/20'
                : 'peer-focus-visible:ring-offset-bg text-fg-subtle peer-checked:bg-bg-raised peer-checked:text-fg peer-checked:shadow-sm',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            <span className="sr-only-isk">{label}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
