'use client';

/**
 * catalogue-actions.tsx
 * Two small forms: change what is on sale, and change which file ships.
 *
 * One component with two shapes rather than two components, because
 * they share the result rendering and the slug, and because a promote
 * button appears per version while the status form appears once.
 */
import { useActionState } from 'react';
import { Card } from '@/components/ui/card';
import {
  type AdminFormState,
  promoteVersionAction,
  setProductStatusAction,
} from './actions';

const EMPTY: AdminFormState = {};

const STATUSES = [
  { value: 'draft', label: 'Draft — not in the shop' },
  { value: 'published', label: 'Published — on sale' },
  { value: 'archived', label: 'Archived — gone from the shop' },
];

function Result({ state }: { state: AdminFormState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-danger mt-2 text-xs">
        {state.error}
      </p>
    );
  }

  if (state.done) {
    return (
      <p role="status" className="text-fg-muted mt-2 text-xs">
        {state.done}
      </p>
    );
  }

  return null;
}

export function CatalogueActions({
  slug,
  status,
  promote,
}: {
  slug: string;
  status?: string;
  promote?: { id: string; label: string };
}) {
  const [statusState, changeStatus, changing] = useActionState(
    setProductStatusAction,
    EMPTY,
  );
  const [promoteState, promoteVersion, promoting] = useActionState(
    promoteVersionAction,
    EMPTY,
  );

  if (promote) {
    return (
      <form action={promoteVersion}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="versionId" value={promote.id} />

        <button
          type="submit"
          disabled={promoting}
          className="border-border text-fg rounded-md border px-3 py-1.5 text-xs font-medium disabled:opacity-60"
        >
          {promoting ? 'Promoting…' : `Make ${promote.label} current`}
        </button>

        <Result state={promoteState} />
      </form>
    );
  }

  return (
    <Card className="p-5">
      <h2 className="text-fg mb-1 text-sm font-semibold">On sale?</h2>
      <p className="text-fg-muted mb-3 text-xs">
        Publishing something with no current version is refused — a buyer would
        pay and receive nothing.
      </p>

      <form action={changeStatus} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="slug" value={slug} />

        <label className="text-xs">
          <span className="text-fg mb-1 block font-medium">Status</span>
          <select
            name="status"
            defaultValue={status}
            className="border-border bg-surface text-fg rounded-md border px-2 py-1.5 text-sm"
          >
            {STATUSES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          disabled={changing}
          className="bg-accent text-accent-fg rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60"
        >
          {changing ? 'Saving…' : 'Save'}
        </button>
      </form>

      <Result state={statusState} />
    </Card>
  );
}
