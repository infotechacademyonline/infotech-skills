'use client';

/**
 * product-commerce-form.tsx
 * Price, download allowance, membership and stamping, edited in place on
 * a workbook's Details tab.
 * Called by: (admin)/admin/products/[slug]/page.tsx.
 *
 * This used to be a read-only list of three figures with a line telling
 * staff to go and change them on the catalogue page instead. The design
 * puts the controls here, which is also where somebody looking at one
 * workbook expects them, and the round trip through another screen was
 * the sort of thing that makes people edit the wrong row.
 *
 * The member price is shown but never typed. It is the list price less
 * the membership discount, and a second box to type it into would be a
 * second number that can disagree with the first - so it recalculates as
 * the price is edited and is submitted by nothing.
 */

import { cn } from 'cn';
import { useActionState, useId, useState } from 'react';
import { updateProductCommerceAction } from '../actions';

/** Keep in step with MEMBER_DISCOUNT on the product page. */
const MEMBER_DISCOUNT = 0.3;

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(cents / 100);
}

export function ProductCommerceForm({
  slug,
  amountCents,
  currency,
  downloadLimit,
  membersIncluded,
  stampDownloads,
}: {
  slug: string;
  amountCents: number | null;
  currency: string;
  downloadLimit: number | null;
  membersIncluded: boolean;
  stampDownloads: boolean;
}) {
  const [state, save, saving] = useActionState(updateProductCommerceAction, {});

  const priceId = useId();
  const limitId = useId();
  const membersId = useId();
  const stampId = useId();

  /*
   * Held in state only so the member price beside it can follow what is
   * being typed. The field is still uncontrolled as far as the form is
   * concerned - the value that gets saved is the one in the DOM.
   */
  const [price, setPrice] = useState(
    amountCents === null ? '' : (amountCents / 100).toFixed(2),
  );
  const [members, setMembers] = useState(membersIncluded);

  const typed = Number(price.replace(/[$,\s]/g, ''));
  const memberPrice =
    price.trim() === '' || !Number.isFinite(typed) || typed <= 0 || !members
      ? null
      : money(Math.round(typed * 100 * (1 - MEMBER_DISCOUNT)), currency);

  return (
    <form action={save}>
      <input type="hidden" name="slug" value={slug} />
      {/*
        The marker that tells the action this form owns the stamping
        field. Without it an unchecked box is indistinguishable from a
        form that never had one, and the catalogue's side panel - which
        posts to this same action - would switch stamping off every time
        somebody saved a price from the list.
      */}
      <input type="hidden" name="stampSubmitted" value="1" />

      <div className="grid gap-3 sm:grid-cols-3 [&>*]:min-w-0">
        <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
          <label htmlFor={priceId} className="text-fg-muted block text-xs">
            Price
          </label>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span className="text-fg-muted text-lg font-semibold">$</span>
            <input
              id={priceId}
              name="price"
              type="text"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="Free"
              className="text-fg w-full min-w-0 bg-transparent text-lg font-semibold outline-none"
            />
          </div>
        </div>

        <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
          <p className="text-fg-muted text-xs">Member price to own</p>
          <p className="text-accent mt-0.5 text-lg font-semibold">
            {memberPrice ?? '—'}
          </p>
        </div>

        <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
          <label htmlFor={limitId} className="text-fg-muted block text-xs">
            Downloads per purchase
          </label>
          <input
            id={limitId}
            name="downloadLimit"
            type="number"
            min={1}
            max={1000}
            defaultValue={downloadLimit ?? ''}
            placeholder="No limit"
            className="text-fg mt-0.5 w-full min-w-0 bg-transparent text-lg font-semibold outline-none"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        <label
          htmlFor={membersId}
          className="border-border-default bg-bg-sunken flex cursor-pointer items-center justify-between gap-4 rounded-xl border p-3"
        >
          <span className="min-w-0">
            <span className="text-fg block text-sm font-medium">
              Include in membership
            </span>
            <span className="text-fg-muted block text-xs">
              Members can read it online and get {MEMBER_DISCOUNT * 100}% off to
              own it.
            </span>
          </span>
          <input
            id={membersId}
            name="membersIncluded"
            type="checkbox"
            checked={members}
            onChange={(event) => setMembers(event.target.checked)}
            className="accent-accent size-5 shrink-0"
          />
        </label>

        <label
          htmlFor={stampId}
          className="border-border-default bg-bg-sunken flex cursor-pointer items-center justify-between gap-4 rounded-xl border p-3"
        >
          <span className="min-w-0">
            <span className="text-fg block text-sm font-medium">
              Stamp every page
            </span>
            <span className="text-fg-muted block text-xs">
              Buyer&rsquo;s name and order number on each page.
            </span>
          </span>
          <input
            id={stampId}
            name="stampDownloads"
            type="checkbox"
            defaultChecked={stampDownloads}
            className="accent-accent size-5 shrink-0"
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm">
          {state.error && (
            <span role="alert" className="text-danger">
              {state.error}
            </span>
          )}
          {state.done && (
            <span role="status" className="text-success">
              {state.done}
            </span>
          )}
        </p>
        <button
          type="submit"
          disabled={saving}
          className={cn(
            'bg-accent text-fg-on-accent rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm',
            saving && 'opacity-60',
          )}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
