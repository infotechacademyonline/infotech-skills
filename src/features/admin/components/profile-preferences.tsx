'use client';

/**
 * profile-preferences.tsx
 * The two cards that save the moment you touch them: "Email me when…"
 * and Appearance.
 * Called by: admin-profile-page.tsx.
 *
 * Neither has a Save button in the design, which is a decision rather
 * than an omission: a switch that needs confirming is a switch people
 * leave half-set. So each change posts straight away.
 *
 * The cost is that a failed save would otherwise leave the screen
 * showing something the database does not agree with. useOptimistic is
 * not enough on its own there - it reverts on error but says nothing -
 * so the error is shown in the card, where the control that failed is.
 */

import { useActionState, useRef, useState } from 'react';
import type { AppearancePreference } from '@/db/schema/auth';
import type { AdminFormState } from '../actions';
import {
  saveAppearanceAction,
  saveNotificationsAction,
} from '../profile-actions';
import type { NotificationPreferences } from '../server/profile';

const EMPTY: AdminFormState = {};

/** Field name, label, and the small print under it, in the design's order. */
const NOTIFICATIONS: {
  name: keyof NotificationPreferences;
  label: string;
  hint?: string;
}[] = [
  { name: 'orderPaid', label: 'A new order is paid' },
  { name: 'paymentFailed', label: 'A payment fails' },
  { name: 'reviewPending', label: 'A review needs approval' },
  { name: 'refundRequested', label: 'A refund is asked for' },
  {
    name: 'weeklySummary',
    label: 'Weekly summary',
    hint: 'Every Monday morning',
  },
];

export function NotificationsCard({
  preferences,
}: {
  preferences: NotificationPreferences;
}) {
  const [state, formAction] = useActionState(saveNotificationsAction, EMPTY);
  const [values, setValues] = useState(preferences);
  const formRef = useRef<HTMLFormElement>(null);

  function toggle(name: keyof NotificationPreferences, next: boolean) {
    setValues((current) => ({ ...current, [name]: next }));
    /*
     * Submitted on the next microtask rather than from inside this
     * handler. The form posts what the DOM holds, and the browser has
     * already applied the click to the checkbox by the time this runs -
     * whereas posting synchronously here sends the value from before
     * the click, so a switch turned on comes straight back off.
     */
    queueMicrotask(() => formRef.current?.requestSubmit());
  }

  return (
    <section className="bg-bg-raised border-border-default rounded-2xl border p-6">
      <h2 className="text-fg text-lg font-bold tracking-tight">
        Email me when…
      </h2>

      <form action={formAction} ref={formRef} className="mt-4">
        <ul className="flex flex-col">
          {NOTIFICATIONS.map((item, index) => (
            <li
              key={item.name}
              className={`flex items-center justify-between gap-4 py-3.5 ${
                index > 0 ? 'border-border-default border-t' : ''
              }`}
            >
              <label
                className="flex-1 cursor-pointer"
                htmlFor={`notify-${item.name}`}
              >
                <span className="text-fg block text-sm font-medium">
                  {item.label}
                </span>
                {item.hint ? (
                  <span className="text-fg-muted block text-xs">
                    {item.hint}
                  </span>
                ) : null}
              </label>
              <input
                type="checkbox"
                id={`notify-${item.name}`}
                name={item.name}
                checked={values[item.name]}
                onChange={(event) => toggle(item.name, event.target.checked)}
                className="accent-accent size-5 cursor-pointer rounded"
              />
            </li>
          ))}
        </ul>
      </form>

      {state.error ? (
        <p className="text-danger mt-3 text-sm">{state.error}</p>
      ) : null}
    </section>
  );
}

/**
 * The three Appearance cards.
 *
 * Each swatch is built from divs rather than an image, so it follows the
 * theme tokens and needs no asset to keep in step with the design.
 */
const APPEARANCES: {
  value: AppearancePreference;
  label: string;
  /** The little preview: [page, sidebar]. */
  swatch: string;
}[] = [
  { value: 'light', label: 'Light', swatch: 'light' },
  { value: 'dark', label: 'Dark', swatch: 'dark' },
  { value: 'auto', label: 'Auto', swatch: 'auto' },
];

function Swatch({ kind }: { kind: string }) {
  if (kind === 'auto') {
    return (
      <div className="border-border-default flex h-14 w-full overflow-hidden rounded-lg border">
        <div className="h-full w-1/2 bg-white" />
        <div className="h-full w-1/2 bg-[#0f172a]" />
      </div>
    );
  }
  const dark = kind === 'dark';
  return (
    <div
      className={`border-border-default flex h-14 w-full gap-1 overflow-hidden rounded-lg border p-1.5 ${
        dark ? 'bg-[#0f172a]' : 'bg-white'
      }`}
    >
      <div
        className={`h-full w-2.5 rounded ${dark ? 'bg-[#1e293b]' : 'bg-[#0f172a]'}`}
      />
      <div
        className={`h-full flex-1 rounded ${dark ? 'bg-[#1e293b]' : 'bg-[#f1f5f9]'}`}
      />
    </div>
  );
}

export function AppearanceCard({
  appearance,
}: {
  appearance: AppearancePreference;
}) {
  const [state, formAction] = useActionState(saveAppearanceAction, EMPTY);
  const [value, setValue] = useState(appearance);
  const formRef = useRef<HTMLFormElement>(null);

  function choose(next: AppearancePreference) {
    setValue(next);
    queueMicrotask(() => formRef.current?.requestSubmit());
  }

  return (
    <section className="bg-bg-raised border-border-default rounded-2xl border p-6">
      <h2 className="text-fg text-lg font-bold tracking-tight">Appearance</h2>

      <form action={formAction} ref={formRef} className="mt-4">
        <div className="grid grid-cols-3 gap-3">
          {APPEARANCES.map((option) => {
            const selected = value === option.value;
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-2.5 transition ${
                  selected
                    ? 'border-accent ring-accent/30 ring-2'
                    : 'border-border-default hover:border-fg-muted'
                }`}
              >
                <Swatch kind={option.swatch} />
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="appearance"
                    value={option.value}
                    checked={selected}
                    onChange={() => choose(option.value)}
                    className="accent-accent size-4"
                  />
                  <span className="text-fg text-sm font-medium">
                    {option.label}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </form>

      {state.error ? (
        <p className="text-danger mt-3 text-sm">{state.error}</p>
      ) : null}
    </section>
  );
}
