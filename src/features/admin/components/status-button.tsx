'use client';

/**
 * status-button.tsx
 * One button that moves a workbook to one status, and says what
 * happened.
 *
 * CatalogueActions already changes status, but it draws a card with a
 * dropdown: pick a state, then press Save. That is the right shape when
 * the question is "which of these should it be" and the wrong one when
 * the page is offering a single specific move - "Unpublish for now"
 * next to a warning, or "Archive" at the foot of the page. Those read
 * as one decision and should take one press.
 *
 * The server action behind this calls requireEditor and refuses to
 * publish a workbook with no file, so this component decides what to
 * draw, never what is allowed.
 */

import { useActionState } from 'react';
import { setProductStatusAction } from '../actions';

const EMPTY = {} as const;

export function StatusButton({
  slug,
  status,
  label,
  busyLabel,
  tone = 'quiet',
}: {
  slug: string;
  /** The status to move to, not the one it is in. */
  status: 'draft' | 'published' | 'archived';
  label: string;
  busyLabel: string;
  tone?: 'quiet' | 'danger';
}) {
  const [state, submit, working] = useActionState(
    setProductStatusAction,
    EMPTY as { error?: string; done?: string },
  );

  const tones = {
    quiet: 'border-border-default bg-bg-raised text-fg hover:border-accent',
    danger: 'border-danger/40 bg-bg-raised text-danger hover:bg-danger/5',
  };

  return (
    <form action={submit} className="inline-flex flex-col items-start gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="status" value={status} />

      <button
        type="submit"
        disabled={working}
        className={`inline-flex items-center rounded-xl border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${tones[tone]}`}
      >
        {working ? busyLabel : label}
      </button>

      {/*
        aria-live, because the outcome appears without a page change.
        Somebody using a screen reader would otherwise press the button
        and be told nothing at all.
      */}
      <p aria-live="polite" className="text-xs">
        {state.error && <span className="text-danger">{state.error}</span>}
        {state.done && <span className="text-success">{state.done}</span>}
      </p>
    </form>
  );
}
