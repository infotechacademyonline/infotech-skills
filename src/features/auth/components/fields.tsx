'use client';

/**
 * fields.tsx
 * The inputs and messages the four auth forms share.
 * Called by: sign-in-form.tsx, sign-up-form.tsx, forgot-password-form.tsx,
 * reset-password-form.tsx.
 *
 * Extracted when the fourth form arrived, not the second. Three of them ask
 * for an email address and two ask for a password, and the details that
 * make those inputs work — the autoComplete token, the error wiring, the
 * label association — are exactly the details that get quietly dropped when
 * markup is copied between files.
 *
 * The autoComplete tokens below are the whole reason this file is worth
 * having. They are not decoration: they are how a password manager knows
 * which field is which. Get `new-password` wrong on the sign-up form and
 * the manager offers to fill the EXISTING password instead of generating a
 * strong one, which is how people end up reusing a password on a site that
 * went to the trouble of checking for breached ones.
 */

import { cn } from 'cn';
import { Mail } from 'lucide-react';
import type { ReactNode } from 'react';

const inputClasses = cn(
  'border-border-default bg-bg text-fg placeholder:text-fg-subtle',
  'focus-visible:border-ring focus-visible:ring-ring/50',
  'h-11 w-full rounded-lg border px-3.5 text-base outline-none',
  'transition-colors focus-visible:ring-3 disabled:opacity-50',
);

const labelClasses = 'text-fg mb-2 block text-sm font-medium';

export function EmailField({
  id,
  value,
  onChange,
  disabled,
  describedBy,
  invalid,
  label = 'Email address',
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string | undefined;
  invalid?: boolean;
  label?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className={labelClasses}>
        {label}
      </label>
      <input
        id={id}
        name="email"
        type="email"
        required
        /*
         * `email`, not `username`. A guess here silently turns off
         * one-tap fill on a phone, which is where most of this store's
         * visitors are.
         */
        autoComplete="email"
        inputMode="email"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className={inputClasses}
        placeholder="you@example.com"
      />
    </div>
  );
}

export function PasswordField({
  id,
  value,
  onChange,
  disabled,
  describedBy,
  invalid,
  label = 'Password',
  /**
   * `current-password` when signing in, `new-password` when choosing one.
   * Required rather than defaulted, so the choice is made at every call
   * site instead of inherited by accident.
   */
  autoComplete,
  hint,
  minLength,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string | undefined;
  invalid?: boolean;
  label?: string;
  autoComplete: 'current-password' | 'new-password';
  hint?: ReactNode;
  minLength?: number;
}) {
  const hintId = hint ? `${id}-hint` : undefined;

  return (
    <div>
      <label htmlFor={id} className={labelClasses}>
        {label}
      </label>
      <input
        id={id}
        name="password"
        type="password"
        required
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        {...(minLength ? { minLength } : {})}
        /*
         * Both ids when there is a hint AND an error, space-separated.
         * aria-describedby takes a list, and a screen reader reads them in
         * order — so somebody who gets the length wrong hears the rule and
         * the error, not one or the other.
         */
        aria-describedby={
          [hintId, describedBy].filter(Boolean).join(' ') || undefined
        }
        aria-invalid={invalid}
        className={inputClasses}
      />
      {hint && (
        <p id={hintId} className="text-fg-subtle mt-2 text-xs">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * An error above the submit button.
 *
 * `role="alert"` so it is announced the moment it appears. The form did not
 * navigate, so without this a screen-reader user presses the button, hears
 * nothing, and has no way to know anything went wrong.
 */
export function FormError({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <p id={id} role="alert" className="text-danger text-sm">
      {children}
    </p>
  );
}

/**
 * The panel that replaces a form once an email is on its way.
 *
 * `role="status"` rather than `alert`: this is good news and not urgent, so
 * it is announced politely, after whatever the screen reader is currently
 * saying, instead of interrupting.
 *
 * ── Why `assertSent` exists ────────────────────────────────────────────
 *
 * This panel used to open with "We sent it to <address>." unconditionally,
 * and for three of the four forms that is simply true. For the
 * forgot-password form it was a lie, and it was caught by reading the real
 * page rather than by any test: asking for a reset link for an address
 * with no account produced "We sent it to nobody@example.test. If you have
 * an account with that address, there is a link in it…" — a sentence that
 * asserts a send and then hedges about it, with nothing in the mail server
 * to back the first half up.
 *
 * It was not a privacy leak, because it said the same thing either way.
 * It was worse than a leak in one respect: it told the person something
 * untrue, which is how somebody ends up waiting for an email that was
 * never going to arrive and never thinks to check they typed the right
 * address.
 *
 * So the lead sentence is opt-out. With `assertSent={false}` the panel
 * renders no claim of its own and the caller writes the whole thing,
 * address included — because only the caller knows whether a message
 * actually went anywhere.
 */
export function CheckYourEmail({
  address,
  children,
  onBack,
  backLabel = 'Use a different email',
  assertSent = true,
}: {
  address: string;
  children: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  assertSent?: boolean;
}) {
  return (
    <div
      role="status"
      className="border-border-default bg-bg-raised rounded-xl border p-6"
    >
      <Mail aria-hidden className="text-accent mb-3 size-6" />
      <h2 className="text-fg mb-2 text-lg font-semibold">Check your email</h2>
      <p className="text-fg-muted text-sm">
        {assertSent && (
          <>
            We sent it to{' '}
            <strong className="text-fg break-all">{address}</strong>.{' '}
          </>
        )}
        {children}
      </p>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="text-accent mt-4 text-sm underline underline-offset-4"
        >
          {backLabel}
        </button>
      )}
    </div>
  );
}

export { inputClasses, labelClasses };
