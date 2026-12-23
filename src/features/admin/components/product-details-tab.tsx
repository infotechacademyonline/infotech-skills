'use client';

/**
 * product-details-tab.tsx
 * The whole Details tab as one form: a workbook's details and its
 * commerce terms, saved together by one button in the page header.
 * Called by: (admin)/admin/products/[slug]/page.tsx.
 *
 * It replaces two separate forms that each had their own Save. The
 * design shows one save for the tab, and the old arrangement had a real
 * problem behind it - both forms carried a price box, so whichever you
 * saved second won and the other silently lost what you had typed.
 *
 * Because there is one submit, this has to know what is unsaved. Every
 * field is held in state and compared against the values the page was
 * drawn with. That comparison drives three things the design asks for:
 * the count in the header bar, the "Edited" pill on a card, and the
 * "· changed" marker on the row itself. Without it the bar could only
 * say "you have edited something, perhaps".
 *
 * The bar is rendered through a portal into a slot the page puts in its
 * header, because the header sits above the tabs and outside this
 * component. The submit button reaches back into the form with the HTML
 * `form` attribute - it is not inside the form in the DOM, so being in
 * the same React tree is not enough.
 */

import { cn } from 'cn';
import { useActionState, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { type AdminFormState, saveProductTabAction } from '../actions';
import type { TrackOption } from './new-workbook-form';

/** Keep in step with MEMBER_DISCOUNT on the product page. */
const MEMBER_DISCOUNT = 0.3;

/**
 * The submit button lives outside the form in the DOM, so it finds it by
 * id. One Details form exists per page, so a fixed id is honest; useId
 * would be a different string on the server and the client's first pass.
 */
const FORM_ID = 'product-details-form';

/** The page's own slot for the header bar. */
export const SAVE_BAR_SLOT_ID = 'product-save-bar';

type Fields = {
  title: string;
  slug: string;
  subtitle: string;
  level: string;
  trackId: string;
  price: string;
  downloadLimit: string;
  membersIncluded: boolean;
  stampDownloads: boolean;
};

type FieldKey = keyof Fields;

const DETAIL_KEYS = ['title', 'slug', 'subtitle', 'level', 'trackId'] as const;
const COMMERCE_KEYS = [
  'price',
  'downloadLimit',
  'membersIncluded',
  'stampDownloads',
] as const;

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(cents / 100);
}

/** The amber "· changed" that the design puts beside an edited label. */
function Changed({ on }: { on: boolean }) {
  if (!on) return null;

  return <span className="text-warm text-xs font-normal"> · changed</span>;
}

/** The "Edited" pill a card wears while it holds unsaved changes. */
function EditedPill({ on }: { on: boolean }) {
  if (!on) return null;

  return (
    <span className="bg-warm-subtle text-warm rounded-full px-2 py-0.5 text-xs font-medium">
      Edited
    </span>
  );
}

export function ProductDetailsTab({
  product,
  tracks,
  currency,
}: {
  product: {
    title: string;
    slug: string;
    subtitle: string | null;
    level: string;
    trackId: string | null;
    amountCents: number | null;
    downloadLimit: number | null;
    membersIncluded: boolean;
    stampDownloads: boolean;
  };
  tracks: TrackOption[];
  currency: string;
}) {
  const initial: Fields = {
    title: product.title,
    slug: product.slug,
    subtitle: product.subtitle ?? '',
    level: product.level,
    trackId: product.trackId ?? '',
    price:
      product.amountCents === null
        ? ''
        : (product.amountCents / 100).toFixed(2),
    downloadLimit:
      product.downloadLimit === null ? '' : String(product.downloadLimit),
    membersIncluded: product.membersIncluded,
    stampDownloads: product.stampDownloads,
  };

  const [fields, setFields] = useState<Fields>(initial);

  /*
   * What the server is known to hold. A successful save makes the saved
   * values the new baseline, so the bar goes away without a reload -
   * saying "2 unsaved changes" over work that is already saved is worse
   * than saying nothing.
   */
  const [saved, setSaved] = useState<Fields>(initial);

  /*
   * The baseline moves inside the action rather than in an effect
   * afterwards, so what gets adopted is what was actually submitted.
   * Watching the result instead would read whatever is in the boxes by
   * the time it resolves, and anything typed while the request was in
   * flight would be marked saved without the server ever seeing it.
   */
  const [state, save, saving] = useActionState(
    async (previous: AdminFormState, formData: FormData) => {
      const sent = fields;
      const result = await saveProductTabAction(previous, formData);

      if (result.done && !result.error) setSaved(sent);

      return result;
    },
    {},
  );

  useEffect(() => {
    if (state.redirect) window.location.assign(state.redirect);
  }, [state.redirect]);

  const priceId = useId();
  const limitId = useId();
  const membersId = useId();
  const stampId = useId();

  const changed = (key: FieldKey): boolean => fields[key] !== saved[key];
  const changedCount = (Object.keys(fields) as FieldKey[]).filter(
    changed,
  ).length;
  const detailsEdited = DETAIL_KEYS.some(changed);
  const commerceEdited = COMMERCE_KEYS.some(changed);

  const set = <K extends FieldKey>(key: K, value: Fields[K]): void =>
    setFields((current) => ({ ...current, [key]: value }));

  const typed = Number(fields.price.replace(/[$,\s]/g, ''));
  const memberPrice =
    fields.price.trim() === '' ||
    !Number.isFinite(typed) ||
    typed <= 0 ||
    !fields.membersIncluded
      ? null
      : money(Math.round(typed * 100 * (1 - MEMBER_DISCOUNT)), currency);

  /*
   * The portal target is looked up after mount: on the server there is
   * no document, and the bar renders nothing until something is edited
   * anyway, so there is no first-paint flash to avoid.
   */
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setSlot(document.getElementById(SAVE_BAR_SLOT_ID));
  }, []);

  const field =
    'border-border-default bg-bg text-fg w-full rounded-xl border px-3 py-2.5 text-sm';
  const label = 'text-fg mb-1.5 block text-sm font-medium';
  const box = 'rounded-xl border p-3';

  const bar = (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <span className="text-fg-muted flex items-center gap-2 text-sm">
        <span className="bg-warm size-2 rounded-full" aria-hidden="true" />
        {changedCount} unsaved {changedCount === 1 ? 'change' : 'changes'}
      </span>
      <button
        type="button"
        onClick={() => setFields(saved)}
        className="border-border-default text-fg hover:bg-bg-sunken rounded-xl border px-4 py-2 text-sm font-medium"
      >
        Discard
      </button>
      <button
        type="submit"
        form={FORM_ID}
        disabled={saving}
        className={cn(
          'bg-accent text-fg-on-accent rounded-xl px-5 py-2 text-sm font-semibold shadow-sm',
          saving && 'opacity-60',
        )}
      >
        {saving ? 'Saving…' : 'Save changes'}
      </button>
    </div>
  );

  return (
    <>
      {slot && changedCount > 0 && createPortal(bar, slot)}

      <form id={FORM_ID} action={save} className="contents">
        <input type="hidden" name="currentSlug" value={saved.slug} />
        {/*
          The marker the commerce action looks for. This form always
          carries the stamping box, and without the marker an unchecked
          one would be indistinguishable from a form that never had it.
        */}
        <input type="hidden" name="stampSubmitted" value="1" />

        <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-fg text-base font-semibold">Product details</h2>
            <EditedPill on={detailsEdited} />
          </div>
          <p className="text-fg-muted mb-4 text-sm">
            What buyers see first on the store.
          </p>

          <div className="grid gap-5 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className={label}>
                Title
                <Changed on={changed('title')} />
              </span>
              <input
                required
                name="title"
                value={fields.title}
                onChange={(event) => set('title', event.target.value)}
                className={field}
                placeholder="e.g. Cloud Security Field Guide"
              />
            </label>

            <label className="sm:col-span-2">
              <span className={label}>
                Web address
                <Changed on={changed('slug')} />
              </span>
              {/* The domain is shown, not editable: it is the same for
                  every workbook, and an input holding it invites
                  somebody to change it to something that will not
                  resolve. */}
              <span className="border-border-default bg-bg focus-within:border-accent flex items-center rounded-xl border px-3 text-sm">
                {/* Hidden on a narrow column rather than shrunk: at
                    this width the prefix would take the whole field and
                    leave the part you came to edit a few characters
                    wide. */}
                <span className="text-fg-subtle hidden shrink-0 py-2.5 lg:inline">
                  infotechskills.com/workbooks/
                </span>
                <input
                  required
                  name="slug"
                  value={fields.slug}
                  onChange={(event) => set('slug', event.target.value)}
                  className="text-fg min-w-0 flex-1 bg-transparent py-2.5 font-mono text-sm outline-none"
                  placeholder="cloud-security-field-guide"
                />
              </span>
            </label>

            <label className="sm:col-span-2">
              <span className={label}>
                Short summary
                <Changed on={changed('subtitle')} />
              </span>
              <textarea
                name="subtitle"
                rows={2}
                value={fields.subtitle}
                onChange={(event) => set('subtitle', event.target.value)}
                className={cn(field, 'resize-y')}
                placeholder="One or two sentences shown on the product card"
              />
            </label>

            <label>
              <span className={label}>
                Track
                <Changed on={changed('trackId')} />
              </span>
              <select
                name="trackId"
                value={fields.trackId}
                onChange={(event) => set('trackId', event.target.value)}
                className={field}
              >
                <option value="">No track</option>
                {tracks.map((track) => (
                  <option key={track.id} value={track.id}>
                    {track.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span className={label}>
                Level
                <Changed on={changed('level')} />
              </span>
              <select
                name="level"
                value={fields.level}
                onChange={(event) => set('level', event.target.value)}
                className={field}
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="beginner_intermediate">
                  Beginner–Intermediate
                </option>
                <option value="all_levels">All levels</option>
              </select>
            </label>
          </div>
        </section>

        <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-fg text-base font-semibold">
              Pricing &amp; access
            </h2>
            <EditedPill on={commerceEdited} />
          </div>
          <p className="text-fg-muted mb-4 text-sm">
            Stripe charges the buyer. You set the price here.
          </p>

          <div className="grid gap-3 sm:grid-cols-3 [&>*]:min-w-0">
            <div
              className={cn(
                box,
                changed('price')
                  ? 'border-warm bg-warm-subtle'
                  : 'border-border-default bg-bg-sunken',
              )}
            >
              <label htmlFor={priceId} className="text-fg-muted block text-xs">
                Price
                <Changed on={changed('price')} />
              </label>
              <div className="mt-0.5 flex items-baseline gap-1">
                <span className="text-fg-muted text-lg font-semibold">$</span>
                <input
                  id={priceId}
                  name="price"
                  type="text"
                  inputMode="decimal"
                  value={fields.price}
                  onChange={(event) => set('price', event.target.value)}
                  placeholder="Free"
                  className="text-fg w-full min-w-0 bg-transparent text-lg font-semibold outline-none"
                />
              </div>
            </div>

            {/*
              Shown, never typed. It is the list price less the
              membership discount, and a second box to type it into
              would be a second number that can disagree with the first.
            */}
            <div className="border-border-default bg-bg-sunken rounded-xl border p-3">
              <p className="text-fg-muted text-xs">Member price to own</p>
              <p className="text-accent mt-0.5 text-lg font-semibold">
                {memberPrice ?? '—'}
              </p>
            </div>

            <div
              className={cn(
                box,
                changed('downloadLimit')
                  ? 'border-warm bg-warm-subtle'
                  : 'border-border-default bg-bg-sunken',
              )}
            >
              <label htmlFor={limitId} className="text-fg-muted block text-xs">
                Downloads per purchase
                <Changed on={changed('downloadLimit')} />
              </label>
              <input
                id={limitId}
                name="downloadLimit"
                type="number"
                min={1}
                max={1000}
                value={fields.downloadLimit}
                onChange={(event) => set('downloadLimit', event.target.value)}
                placeholder="No limit"
                className="text-fg mt-0.5 w-full min-w-0 bg-transparent text-lg font-semibold outline-none"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-2">
            <label
              htmlFor={membersId}
              className={cn(
                box,
                'flex cursor-pointer items-center justify-between gap-4',
                changed('membersIncluded')
                  ? 'border-warm bg-warm-subtle'
                  : 'border-border-default bg-bg-sunken',
              )}
            >
              <span className="min-w-0">
                <span className="text-fg block text-sm font-medium">
                  Include in membership
                  <Changed on={changed('membersIncluded')} />
                </span>
                <span className="text-fg-muted block text-xs">
                  Members can read it online and get {MEMBER_DISCOUNT * 100}%
                  off to own it.
                </span>
              </span>
              <input
                id={membersId}
                name="membersIncluded"
                type="checkbox"
                checked={fields.membersIncluded}
                onChange={(event) =>
                  set('membersIncluded', event.target.checked)
                }
                className="accent-accent size-5 shrink-0"
              />
            </label>

            <label
              htmlFor={stampId}
              className={cn(
                box,
                'flex cursor-pointer items-center justify-between gap-4',
                changed('stampDownloads')
                  ? 'border-warm bg-warm-subtle'
                  : 'border-border-default bg-bg-sunken',
              )}
            >
              <span className="min-w-0">
                <span className="text-fg block text-sm font-medium">
                  Stamp every page
                  <Changed on={changed('stampDownloads')} />
                </span>
                <span className="text-fg-muted block text-xs">
                  Buyer&rsquo;s name and order number on each page.
                </span>
              </span>
              <input
                id={stampId}
                name="stampDownloads"
                type="checkbox"
                checked={fields.stampDownloads}
                onChange={(event) =>
                  set('stampDownloads', event.target.checked)
                }
                className="accent-accent size-5 shrink-0"
              />
            </label>
          </div>

          <p aria-live="polite" className="mt-4 text-sm">
            {state.error && (
              <span role="alert" className="text-danger">
                {state.error}
              </span>
            )}
            {state.done && !state.error && changedCount === 0 && (
              <span role="status" className="text-success">
                {state.done}
              </span>
            )}
          </p>
        </section>
      </form>
    </>
  );
}
