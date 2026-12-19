'use client';

/**
 * membership-plans.tsx
 * The Membership section of Settings, where a plan's price is set.
 * Used by: admin-settings-page.tsx.
 *
 * Its own component rather than more markup inside the settings page
 * for one reason: this is the only part of that screen that writes
 * through a different action, and keeping it separate means the big
 * unsaved-changes bar does not have to know about it. A price change
 * here saves on its own, immediately, because a price is one decision
 * and not part of a form somebody fills in top to bottom.
 *
 * There are no <form> elements in here, which is the whole trick. The
 * settings screen wraps its entire body in one, and HTML does not allow
 * a form inside a form: the browser silently drops the inner one, so a
 * click on "Save" submits the OUTER form instead and the price action
 * never runs. Nothing catches that - it type-checks, it lints, it
 * renders - and the only symptom is a button that quietly does the
 * wrong thing. So these buttons call the action themselves.
 */

import { useState, useTransition } from 'react';
import type { AdminFormState } from '@/features/admin/actions';
import {
  setPlanActiveAction,
  setPlanPriceAction,
} from '@/features/admin/plan-actions';
import type { PlanSummary } from '@/features/admin/server/plans';
import { formatAmount } from '@/features/admin/server/plans';

const CARD_BORDER = 'border-border-default rounded-xl border p-5';

/** "/month" and "/year", the way the pricing page says it. */
function per(interval: 'month' | 'year'): string {
  return interval === 'month' ? '/month' : '/year';
}

function PlanCard({ plan }: { plan: PlanSummary }) {
  const [state, setState] = useState<AdminFormState>({});
  const [pending, startTransition] = useTransition();

  /*
   * The box starts at the stored price in whole units, not cents: it is
   * what somebody would type. Empty when there is no price yet, rather
   * than "0", which would look like a decision somebody made.
   */
  const stored =
    plan.amountCents === null ? '' : String(plan.amountCents / 100);
  const [amount, setAmount] = useState(stored);

  const changed = amount.trim() !== stored;

  /** Calls a server action directly, since there is no form to submit. */
  function run(
    action: (
      previous: AdminFormState,
      data: FormData,
    ) => Promise<AdminFormState>,
    fields: Record<string, string>,
  ) {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    startTransition(async () => {
      setState(await action({}, data));
    });
  }

  return (
    <div className={CARD_BORDER}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-fg text-sm font-semibold">{plan.name}</span>
        <span
          className={
            plan.isActive
              ? 'bg-success/15 text-success rounded-md px-2 py-0.5 text-xs font-semibold'
              : 'bg-bg-sunken text-fg-muted rounded-md px-2 py-0.5 text-xs'
          }
        >
          {plan.isActive ? 'On sale' : 'Off sale'}
        </span>
      </div>

      <p className="text-fg mt-3 text-2xl font-bold">
        {plan.amountCents === null
          ? '—'
          : formatAmount(plan.amountCents, plan.currency)}
        <span className="text-fg-muted text-sm font-normal">
          {per(plan.interval)}
        </span>
      </p>

      {plan.tagline ? (
        <p className="text-fg-subtle mt-1 text-xs">{plan.tagline}</p>
      ) : null}

      <div className="mt-4 flex items-end gap-2">
        <label className="flex-1">
          <span className="text-fg-muted block text-xs font-medium">
            Price in {plan.currency}
          </span>
          <input
            name="amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            /*
             * inputMode rather than type="number": a number input in
             * Chrome scrolls its value when the wheel passes over a
             * focused field, which is a way to change a price without
             * meaning to.
             */
            inputMode="decimal"
            placeholder="15"
            className="border-border-default bg-bg text-fg mt-1 w-full rounded-lg border px-3 py-2 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={() => run(setPlanPriceAction, { planId: plan.id, amount })}
          disabled={!changed || pending}
          className="bg-accent text-fg-on-accent hover:bg-accent-hover rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {pending ? 'Saving…' : 'Save'}
        </button>
      </div>

      <button
        type="button"
        onClick={() =>
          run(setPlanActiveAction, {
            planId: plan.id,
            isActive: plan.isActive ? 'false' : 'true',
          })
        }
        disabled={pending}
        className="border-border-default text-fg hover:bg-bg-sunken mt-3 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
      >
        {plan.isActive ? 'Take off sale' : 'Put on sale'}
      </button>

      {state.error ? (
        <p className="text-danger mt-3 text-xs font-medium">{state.error}</p>
      ) : null}
      {!state.error && state.done ? (
        <p className="text-success mt-3 text-xs font-medium">{state.done}</p>
      ) : null}
    </div>
  );
}

export function MembershipPlans({ plans }: { plans: PlanSummary[] }) {
  if (plans.length === 0) {
    return (
      <p className="text-fg-muted mt-5 text-sm">
        No membership plans exist yet.
      </p>
    );
  }

  return (
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      {plans.map((plan) => (
        <PlanCard key={plan.id} plan={plan} />
      ))}
    </div>
  );
}
