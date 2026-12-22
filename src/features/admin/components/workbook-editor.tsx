'use client';

/**
 * workbook-editor.tsx
 * The panel beside the catalogue: what a workbook costs, how many times
 * it may be downloaded, and whether members read it included.
 *
 * Three fields, not the whole product. The full editor lives on the
 * workbook's own page; this one is for the change staff make twenty
 * times a week, and keeping it narrow is what stops a stale tab from
 * overwriting a title somebody else just fixed.
 */

import { cn } from 'cn';
import { ArrowUpRight, Upload } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useId } from 'react';
import { ProductCover } from '@/features/catalog/components/product-cover';
import { updateProductCommerceAction } from '../actions';

export interface EditableWorkbook {
  slug: string;
  title: string;
  type: string;
  /* That track's colour token, for the cover's hue and foot label. */
  trackColourToken: string | null;
  status: string;
  priceLabel: string;
  amountCents: number | null;
  downloadLimit: number | null;
  membersIncluded: boolean;
  hasCurrentVersion: boolean;
}

export function WorkbookEditor({ workbook }: { workbook: EditableWorkbook }) {
  const [state, save, saving] = useActionState(updateProductCommerceAction, {});
  const priceId = useId();
  const limitId = useId();
  const membersId = useId();

  const published = workbook.status === 'published';

  return (
    <aside className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-fg font-semibold">Edit workbook</h2>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
            published
              ? 'bg-success/10 text-success'
              : 'bg-bg-sunken text-fg-muted',
          )}
        >
          <span
            className={cn(
              'size-1.5 rounded-full',
              published ? 'bg-success' : 'bg-fg-subtle',
            )}
            aria-hidden="true"
          />
          {published ? 'Published' : 'Draft'}
        </span>
      </div>

      {/* What the shop shows, so staff can price against the real thing. */}
      <div className="bg-navy-900 mt-4 flex items-center gap-4 rounded-2xl p-4">
        <ProductCover
          slug={workbook.slug}
          title={workbook.title}
          type={workbook.type}
          colourToken={workbook.trackColourToken ?? undefined}
          className="h-20 w-16 shrink-0 rounded-lg"
        />
        <div className="min-w-0">
          <p className="text-on-navy-subtle text-[10px] font-semibold tracking-[0.18em] uppercase">
            Store preview
          </p>
          <p className="text-on-navy mt-1 font-semibold">{workbook.title}</p>
          <p className="text-on-navy-muted mt-0.5 text-xs">
            {workbook.priceLabel}
            {workbook.membersIncluded ? ' · Included in membership' : ''}
          </p>
        </div>
      </div>

      <form action={save} className="mt-5">
        <input type="hidden" name="slug" value={workbook.slug} />

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={priceId}
              className="text-fg block text-sm font-medium"
            >
              Price (USD)
            </label>
            <input
              id={priceId}
              name="price"
              type="text"
              inputMode="decimal"
              defaultValue={
                workbook.amountCents === null
                  ? ''
                  : (workbook.amountCents / 100).toFixed(2)
              }
              placeholder="Free"
              className="border-border-default bg-bg focus:border-accent mt-1.5 w-full rounded-xl border px-3 py-2 text-sm outline-none"
            />
            <p className="text-fg-subtle mt-1 text-xs">Empty means free.</p>
          </div>

          <div>
            <label
              htmlFor={limitId}
              className="text-fg block text-sm font-medium"
            >
              Download limit
            </label>
            <input
              id={limitId}
              name="downloadLimit"
              type="number"
              min={1}
              max={1000}
              defaultValue={workbook.downloadLimit ?? ''}
              placeholder="No limit"
              className="border-border-default bg-bg focus:border-accent mt-1.5 w-full rounded-xl border px-3 py-2 text-sm outline-none"
            />
            <p className="text-fg-subtle mt-1 text-xs">Empty means no limit.</p>
          </div>
        </div>

        <div className="border-border-default bg-bg-sunken mt-4 flex items-center justify-between gap-4 rounded-xl border p-4">
          <label htmlFor={membersId} className="min-w-0">
            <span className="text-fg block text-sm font-medium">
              Included in membership
            </span>
            <span className="text-fg-muted block text-xs">
              Members can read it online
            </span>
          </label>
          <input
            id={membersId}
            name="membersIncluded"
            type="checkbox"
            defaultChecked={workbook.membersIncluded}
            className="accent-accent size-5 shrink-0"
          />
        </div>

        {state.error ? (
          <p
            role="alert"
            className="bg-danger/10 text-danger mt-4 rounded-xl px-3 py-2 text-sm font-medium"
          >
            {state.error}
          </p>
        ) : null}
        {state.done ? (
          <p
            role="status"
            className="bg-success/10 text-success mt-4 rounded-xl px-3 py-2 text-sm font-medium"
          >
            {state.done}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving}
            className="bg-navy-900 text-on-navy flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          <Link
            href={`/admin/products/${workbook.slug}`}
            className="border-border-default text-fg hover:border-accent hover:text-accent inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors"
          >
            Full editor <ArrowUpRight className="size-4" />
          </Link>
        </div>
      </form>

      {/*
        The file lives on the workbook's own page, where the upload,
        the version history and the "which file do buyers get" switch
        are already together. A second uploader here would be a second
        place for that to go wrong.
      */}
      <Link
        href={`/admin/products/${workbook.slug}`}
        className={cn(
          'mt-4 grid place-items-center rounded-2xl border border-dashed px-4 py-6 text-center transition-colors',
          workbook.hasCurrentVersion
            ? 'border-border-default hover:border-accent'
            : 'border-danger/40 bg-danger/5 hover:border-danger',
        )}
      >
        <Upload
          className={cn(
            'size-5',
            workbook.hasCurrentVersion ? 'text-accent' : 'text-danger',
          )}
        />
        <span className="text-fg mt-2 text-sm font-medium">
          {workbook.hasCurrentVersion
            ? 'Upload a new version'
            : 'No file — buyers would get nothing'}
        </span>
        <span className="text-fg-muted mt-1 text-xs">
          Virus-scanned before it goes live
        </span>
      </Link>
    </aside>
  );
}
