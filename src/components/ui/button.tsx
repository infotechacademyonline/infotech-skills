/**
 * button.tsx
 * The only button in the app.
 * Called by: anything with a clickable action.
 *
 * Note there is no 'use client' at the top. In the Next.js App Router every
 * component is a SERVER component unless it says otherwise: it runs during
 * rendering, on the server, and ships no JavaScript to the browser. A plain
 * button with no onClick does not need any, so it stays a server component
 * and costs the visitor nothing to download.
 *
 * Two exports, deliberately:
 *   <Button>        for real <button> elements that submit or act
 *   buttonClasses() for an <a>/<Link> that should merely LOOK like a button
 *
 * They are not interchangeable. A link navigates and belongs in the tab
 * order as a link; a button acts. Using <div onClick> for either is the
 * single most common accessibility bug on the web: no keyboard focus, no
 * Enter key, nothing announced to a screen reader.
 */
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

/*
 * Shared by every variant. Of these, two earn their place:
 *
 * `transition-colors` with a token duration, so hover is felt rather than
 * seen as a flicker — and it is automatically disabled for anyone whose
 * system asks for reduced motion, because globals.css handles that once.
 *
 * `disabled:` rules, because a disabled button that still looks clickable
 * is a button people click repeatedly during checkout.
 */
const base = [
  'inline-flex items-center justify-center gap-2',
  'font-medium whitespace-nowrap',
  'rounded-md border',
  'transition-colors duration-200',
  'disabled:pointer-events-none disabled:opacity-50',
  /* The focus ring comes from globals.css :focus-visible, so it can never
     be forgotten here or removed by a well-meaning `outline-none`. */
].join(' ');

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-fg-on-accent border-transparent hover:bg-accent-hover',
  secondary:
    'bg-bg-raised text-fg border-border-default hover:border-border-strong hover:bg-bg-sunken',
  ghost:
    'bg-transparent text-fg-muted border-transparent hover:bg-bg-sunken hover:text-fg',
  danger: 'bg-danger text-white border-transparent hover:opacity-90',
};

/*
 * Heights are 36 / 44 / 52px. The medium one is 44px on purpose: that is
 * the minimum touch target in WCAG 2.2 (2.5.8) and Apple's guidance alike.
 * A 32px button is comfortable with a mouse and a nuisance with a thumb.
 */
const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-sm',
  md: 'h-11 px-5 text-sm',
  lg: 'h-13 px-7 text-base',
};

export function buttonClasses(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
): string {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  /*
   * `type` defaults to "button", not "submit". HTML's own default is
   * "submit", so a button placed inside a form for an unrelated purpose —
   * "add another file", say — silently submits the form. Defaulting the
   * other way means a submit button has to ask for it.
   */
  return (
    <button
      className={buttonClasses(variant, size, className)}
      type={type}
      {...props}
    />
  );
}
