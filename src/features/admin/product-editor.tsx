'use client';
import { useActionState, useEffect } from 'react';
import { PRODUCT_TYPE_LABELS } from '@/features/catalog/labels';
import { type AdminFormState, saveProductAction } from './actions';

const EMPTY: AdminFormState = {};
export function ProductEditor({
  product,
  bare = false,
}: {
  /**
   * Draw the fields only: no card, no heading, no Cancel link.
   *
   * The workbook page supplies its own card and its own "Product
   * details" heading, and two headings stacked on one form reads as
   * two forms. Every field stays either way - saveProductAction reads
   * the whole form, so a field left out of the markup is not left
   * alone, it is submitted empty and clears what was there.
   */
  bare?: boolean;
  product?: {
    id: string;
    title: string;
    slug: string;
    type: 'pdf' | 'bundle' | 'video_course' | 'file_pack';
    subtitle: string | null;
    level: string;
    isFree: boolean;
    includesAnswerSheet: boolean;
    amountCents: number | null;
  };
}) {
  const [state, action, pending] = useActionState(saveProductAction, EMPTY);
  useEffect(() => {
    const next = state as AdminFormState & { redirect?: string };
    if (next.redirect) window.location.assign(next.redirect);
  }, [state]);
  return (
    <form
      action={action}
      className={
        bare
          ? ''
          : 'bg-bg-raised border-border-default rounded-[1.75rem] border p-5 shadow-sm sm:p-8'
      }
    >
      {product && <input type="hidden" name="id" value={product.id} />}
      {!bare && (
        <div className="mb-6">
          <p className="text-accent text-xs font-semibold tracking-[0.16em] uppercase">
            {product ? 'Edit product' : 'New product'}
          </p>
          <h2 className="text-fg mt-2 text-xl font-semibold">
            {product ? 'Refine the product page' : 'Add a new digital product'}
          </h2>
          <p className="text-fg-muted mt-1 text-sm">
            Keep the promise clear, the price easy to scan, and the delivery
            file ready before publishing.
          </p>
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Title
          </span>
          <input
            required
            name="title"
            defaultValue={product?.title}
            className="border-border-default bg-bg w-full rounded-xl border px-3 py-2.5 text-sm"
            placeholder="e.g. Cloud Security Field Guide"
          />
        </label>
        <label>
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Product format
          </span>
          <select
            name="type"
            defaultValue={product?.type ?? 'pdf'}
            className="border-border-default bg-bg text-fg w-full rounded-xl border px-3 py-2.5 text-sm"
          >
            {(['pdf', 'bundle', 'video_course', 'file_pack'] as const).map(
              (type) => (
                <option key={type} value={type}>
                  {PRODUCT_TYPE_LABELS[type]}
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Web address
          </span>
          {/* The domain is shown, not editable: it is the same for
              every workbook, and an input holding it invites somebody
              to change it to something that will not resolve. */}
          <span className="border-border-default bg-bg focus-within:border-accent flex items-center rounded-xl border px-3 text-sm">
            {/* Hidden on a narrow column rather than shrunk: at this
                width the prefix would take the whole field and leave
                the part you came to edit a few characters wide. */}
            <span className="text-fg-subtle hidden shrink-0 py-2.5 lg:inline">
              infotechskills.com/workbooks/
            </span>
            <input
              required
              name="slug"
              defaultValue={product?.slug}
              className="text-fg min-w-0 flex-1 bg-transparent py-2.5 font-mono text-sm outline-none"
              placeholder="cloud-security-field-guide"
            />
          </span>
        </label>
        <label>
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Level
          </span>
          <select
            name="level"
            defaultValue={product?.level ?? 'beginner'}
            className="border-border-default bg-bg w-full rounded-xl border px-3 py-2.5 text-sm"
          >
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="beginner_intermediate">Beginner–Intermediate</option>
            <option value="all_levels">All levels</option>
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Short summary
          </span>
          <input
            name="subtitle"
            defaultValue={product?.subtitle ?? ''}
            className="border-border-default bg-bg w-full rounded-xl border px-3 py-2.5 text-sm"
            placeholder="Practical exercises for safer cloud deployments"
          />
        </label>
        <label>
          <span className="text-fg mb-1.5 block text-sm font-medium">
            Price (USD)
          </span>
          <input
            name="amount"
            type="number"
            min="0"
            step="0.01"
            defaultValue={
              product?.amountCents == null
                ? ''
                : (product.amountCents / 100).toFixed(2)
            }
            className="border-border-default bg-bg w-full rounded-xl border px-3 py-2.5 text-sm"
            placeholder="29.00"
          />
        </label>
        <label className="bg-accent-subtle flex items-center gap-3 rounded-xl p-3 text-sm">
          <input
            name="isFree"
            type="checkbox"
            defaultChecked={product?.isFree}
            className="size-4"
          />
          <span>
            <span className="text-fg block font-medium">Free product</span>
            <span className="text-fg-muted text-xs">
              Collect interest without charging.
            </span>
          </span>
        </label>
        <label className="border-border-default bg-bg flex items-center gap-3 rounded-xl border p-3 text-sm sm:col-span-2">
          <input
            name="includesAnswerSheet"
            type="checkbox"
            defaultChecked={product?.includesAnswerSheet}
            className="size-4"
          />
          <span>
            <span className="text-fg block font-medium">
              This product includes an answer sheet
            </span>
            <span className="text-fg-muted text-xs">
              Every new release must include a companion answer-sheet PDF.
            </span>
          </span>
        </label>
      </div>
      {state.error && (
        <p role="alert" className="text-danger mt-4 text-sm">
          {state.error}
        </p>
      )}
      {state.done && (
        <p role="status" className="text-success mt-4 text-sm">
          {state.done}
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        {!bare && (
          <a href="/admin/products" className="text-fg-muted px-3 py-2 text-sm">
            Cancel
          </a>
        )}
        <button
          type="submit"
          disabled={pending}
          className="bg-accent text-fg-on-accent rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-60"
        >
          {pending ? 'Saving…' : product ? 'Save changes' : 'Create draft'}
        </button>
      </div>
    </form>
  );
}
