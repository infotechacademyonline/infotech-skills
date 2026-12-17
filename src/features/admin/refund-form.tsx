'use client';

/**
 * refund-form.tsx
 * The only button in the panel that moves money.
 *
 * It asks for three things before it will do anything: a reason, an optional
 * partial amount, and a
 * deliberate confirmation. Neither is ceremony. The reason is the first
 * question anybody asks months later, usually of somebody who was not
 * there, and the confirmation exists because this sits in a list where
 * the row above and the row below look almost identical.
 */
import { useActionState, useState } from 'react';
import { type AdminFormState, refundOrderAction } from './actions';

const EMPTY: AdminFormState = {};

export function RefundForm({
  orderId,
  label,
  email,
}: {
  orderId: string;
  label: string;
  email: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, refund, refunding] = useActionState(refundOrderAction, EMPTY);

  if (state.done) {
    return (
      <p role="status" className="text-fg-muted mt-2 text-xs">
        {state.done}
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border-border text-fg mt-2 rounded-md border px-3 py-1.5 text-xs font-medium"
      >
        Refund…
      </button>
    );
  }

  return (
    <form action={refund} className="border-border mt-3 border-t pt-3">
      <input type="hidden" name="orderId" value={orderId} />

      {/*
        The amount and the customer are repeated here, in the confirm
        step, on purpose. They are what the person is actually deciding
        about, and reading them off a row they clicked a moment ago is
        not the same as being shown them again now.
      */}
      <p className="text-fg mb-2 text-xs font-medium">
        Refund {label} to {email}? This cannot be undone here.
      </p>

      <label className="block text-xs">
        <span className="text-fg mb-1 block font-medium">Why</span>
        <input
          name="reason"
          required
          minLength={4}
          placeholder="Duplicate purchase, asked by email"
          className="border-border bg-surface text-fg w-full rounded-md border px-2 py-1.5 text-sm"
        />
      </label>

      <label className="mt-2 block text-xs">
        <span className="text-fg mb-1 block font-medium">
          Partial amount in cents (optional)
        </span>
        <input
          name="amountCents"
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder="Leave empty for full refund"
          className="border-border bg-surface text-fg w-full rounded-md border px-2 py-1.5 text-sm"
        />
      </label>

      <div className="mt-2 flex gap-2">
        <button
          type="submit"
          disabled={refunding}
          className="bg-danger text-danger-fg rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-60"
        >
          {refunding ? 'Refunding…' : `Refund ${label}`}
        </button>

        <button
          type="button"
          onClick={() => setOpen(false)}
          className="border-border text-fg rounded-md border px-3 py-1.5 text-xs font-medium"
        >
          Cancel
        </button>
      </div>

      {state.error && (
        <p role="alert" className="text-danger mt-2 text-xs">
          {state.error}
        </p>
      )}
    </form>
  );
}
