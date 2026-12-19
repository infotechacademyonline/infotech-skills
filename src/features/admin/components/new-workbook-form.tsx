'use client';

/**
 * new-workbook-form.tsx
 * The New workbook screen: five sections, a live store preview, and a
 * checklist that says what is still missing before it can be published.
 * Called by: src/app/(admin)/admin/products/new/page.tsx.
 *
 * A client component in one piece because the preview and the checklist
 * read nearly every field. Splitting the sections into their own
 * components would mean lifting all of that state up here anyway and
 * passing it back down, which is the same coupling with more files.
 */

import { useActionState, useEffect, useMemo, useState } from 'react';
import type { AdminFormState } from '../actions';
import { createWorkbookAction } from '../workbook-actions';

const EMPTY: AdminFormState = {};

export interface TrackOption {
  id: string;
  slug: string;
  name: string;
  colourToken: string;
}

/** The formats the design offers, in the order it shows them. */
const FORMATS = [
  {
    value: 'pdf',
    name: 'PDF workbook',
    hint: 'Read online and download',
    available: true,
  },
  {
    value: 'file_pack',
    name: 'Printable',
    hint: 'Worksheets made to print',
    available: true,
  },
  {
    value: 'video_course',
    name: 'Video course',
    hint: 'Coming later',
    available: false,
  },
] as const;

const LEVELS = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'beginner_intermediate', label: 'Beginner–Intermediate' },
  { value: 'all_levels', label: 'All levels' },
] as const;

const SECTIONS = [
  { id: 'basics', label: 'Basics' },
  { id: 'track-format', label: 'Track & format' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'files', label: 'Files & thumbnail' },
  { id: 'delivery', label: 'Delivery' },
] as const;

/**
 * Turn a title into a web address.
 *
 * Only ever used to fill the field in, never to overwrite what somebody
 * typed there: an address that rewrites itself under the cursor is the
 * sort of thing that gets a workbook published at the wrong URL.
 */
function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * What a new workbook starts with, from Settings.
 *
 * Passed in rather than read here, because this is a client component
 * and the settings live in the database. The two numbers are the whole
 * point of the Downloads & security section: changing them there is
 * what makes them change here.
 */
export interface WorkbookDefaults {
  downloadLimit: number;
  stampDownloads: boolean;
}

export function NewWorkbookForm({
  tracks,
  defaults,
}: {
  tracks: TrackOption[];
  defaults: WorkbookDefaults;
}) {
  const [state, action, pending] = useActionState(createWorkbookAction, EMPTY);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [summary, setSummary] = useState('');
  const [trackId, setTrackId] = useState<string>(tracks[0]?.id ?? '');
  const [level, setLevel] = useState<string>('intermediate');
  const [type, setType] = useState<string>('pdf');
  const [price, setPrice] = useState('');
  const [isFree, setIsFree] = useState(false);
  const [membersIncluded, setMembersIncluded] = useState(true);
  const [includesAnswerSheet, setIncludesAnswerSheet] = useState(false);
  const [downloadLimit, setDownloadLimit] = useState(defaults.downloadLimit);

  useEffect(() => {
    const next = state as AdminFormState & { redirect?: string };
    if (next.redirect) window.location.assign(next.redirect);
  }, [state]);

  const effectiveSlug = slugTouched ? slug : slugify(title);
  const track = tracks.find((t) => t.id === trackId) ?? null;

  /*
   * The six things the design lists, in its order. Written out rather
   * than derived from the fields so that the wording on screen and the
   * thing being checked stay the same thing: a checklist that ticks
   * itself for a reason nobody can read is worse than none.
   */
  const checklist = useMemo(
    () => [
      { label: 'Add a title', done: title.trim() !== '' },
      { label: 'Pick a track and level', done: trackId !== '' && level !== '' },
      { label: 'Choose a format', done: type !== '' },
      {
        label: 'Set a price, or make it free',
        done: isFree || Number(price.replace(/[$,\s]/g, '')) > 0,
      },
      /*
       * Never ticked here, and that is honest rather than unfinished.
       * A file has to belong to a workbook, and this one does not exist
       * until the draft is saved, so the upload lives on the workbook
       * page. The checklist says so instead of pretending.
       */
      { label: 'Upload the main workbook PDF', done: false },
      { label: 'Write a short summary', done: summary.trim() !== '' },
    ],
    [title, trackId, level, type, isFree, price, summary],
  );
  const doneCount = checklist.filter((item) => item.done).length;

  const priceLabel = (() => {
    if (isFree) return 'Free';
    const value = Number(price.replace(/[$,\s]/g, ''));
    if (!price.trim() || !Number.isFinite(value)) return '$—';
    return `$${value.toFixed(2)}`;
  })();

  const field =
    'border-border-default bg-bg w-full rounded-xl border px-3 py-2.5 text-sm';

  return (
    <form action={action}>
      {/* The fields the preview does not need, carried as hidden inputs
          so the action still receives a complete form. */}
      <input type="hidden" name="trackId" value={trackId} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="level" value={level} />
      <input type="hidden" name="slug" value={effectiveSlug} />
      <input type="hidden" name="downloadLimit" value={downloadLimit} />

      {/*
        The header row the design puts above everything: where you are,
        whether it is saved, and the three things you can do about it.
      */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-fg-muted text-sm">
            <ol className="flex list-none flex-wrap items-center gap-1.5 p-0">
              <li>
                <a href="/admin" className="hover:text-fg">
                  Admin
                </a>
              </li>
              <li aria-hidden>/</li>
              <li>
                <a href="/admin/products" className="hover:text-fg">
                  Products
                </a>
              </li>
              <li aria-hidden>/</li>
              <li aria-current="page" className="text-fg font-medium">
                New workbook
              </li>
            </ol>
          </nav>

          <h1 className="font-display text-fg mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
            New workbook
          </h1>
          <p className="text-fg-muted mt-2 text-sm">
            Fill in the details below. You can save a draft at any time and
            publish when the checklist is complete.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <p className="text-fg-muted flex items-center gap-2 text-sm">
            <span
              aria-hidden
              className="bg-border-default inline-block size-2 rounded-full"
            />
            Not saved yet
          </p>
          <a href="/admin/products" className="text-fg px-3 py-2 text-sm">
            Cancel
          </a>
          <button
            type="submit"
            disabled={pending}
            className="border-border-default bg-bg-raised text-fg rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-60"
          >
            {pending ? 'Saving…' : 'Save draft'}
          </button>
          {/*
            Disabled, and it stays that way on this screen. Publishing
            needs the main workbook PDF, which cannot be uploaded until
            the workbook exists to attach it to - so the honest order is
            save the draft, add the file on its page, publish there. A
            button that looked ready and then refused would be worse.
          */}
          <button
            type="button"
            disabled
            title="Save the draft and upload the workbook PDF first"
            className="bg-accent text-fg-on-accent inline-flex cursor-not-allowed items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold opacity-50"
          >
            <span aria-hidden>🔒</span>
            Publish
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {SECTIONS.map((section, index) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            className="border-border-default bg-bg-raised text-fg hover:border-accent inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium"
          >
            <span className="bg-navy-900 text-on-navy inline-flex size-5 items-center justify-center rounded-full text-xs font-semibold">
              {index + 1}
            </span>
            {section.label}
          </a>
        ))}
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem] [&>*]:min-w-0">
        <div className="flex flex-col gap-5">
          <section
            id="basics"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <h2 className="font-display text-xl font-bold">Basics</h2>
            <p className="text-fg-muted mt-1 text-sm">
              What buyers see first on the store.
            </p>

            <label className="mt-5 block">
              <span className="text-fg mb-1.5 block text-sm font-medium">
                Title
              </span>
              <input
                required
                name="title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={field}
                placeholder="e.g. [Topic] Lab Workbook"
              />
            </label>

            <label className="mt-4 block">
              <span className="text-fg mb-1.5 block text-sm font-medium">
                Web address
              </span>
              <span className="border-border-default bg-bg focus-within:border-accent flex items-center rounded-xl border px-3 text-sm">
                <span className="text-fg-subtle hidden shrink-0 py-2.5 lg:inline">
                  infotechskills.com/workbooks/
                </span>
                <input
                  value={effectiveSlug}
                  onChange={(event) => {
                    setSlugTouched(true);
                    setSlug(event.target.value);
                  }}
                  className="text-fg min-w-0 flex-1 bg-transparent py-2.5 font-mono text-sm outline-none"
                  placeholder="made-from-the-title"
                />
              </span>
              <span className="text-fg-muted mt-1.5 block text-xs">
                Filled in for you from the title. Change it only if you need to.
              </span>
            </label>

            <label className="mt-4 block">
              <span className="text-fg mb-1.5 block text-sm font-medium">
                Short summary
              </span>
              <textarea
                name="subtitle"
                value={summary}
                maxLength={160}
                rows={2}
                onChange={(event) => setSummary(event.target.value)}
                className={field}
                placeholder="One or two sentences shown on the product card"
              />
              <span className="text-fg-muted mt-1 block text-right text-xs tabular-nums">
                {summary.length} / 160
              </span>
            </label>

            <label className="mt-2 block">
              <span className="text-fg mb-1.5 block text-sm font-medium">
                Full description
              </span>
              <textarea
                name="descriptionMd"
                rows={8}
                className={field}
                placeholder="What will buyers learn? Which labs are inside? Who is it for?"
              />
            </label>
          </section>

          <section
            id="track-format"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <h2 className="font-display text-xl font-bold">
              Track &amp; format
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Helps buyers find it, and sets the cover colour.
            </p>

            <fieldset className="mt-5">
              <legend className="text-fg mb-2 text-sm font-medium">
                Track
              </legend>
              <div className="flex flex-wrap gap-2">
                {tracks.map((option) => (
                  <label
                    key={option.id}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium ${
                      trackId === option.id
                        ? 'border-accent text-accent bg-accent-subtle'
                        : 'border-border-default bg-bg text-fg'
                    }`}
                  >
                    <input
                      type="radio"
                      name="trackChoice"
                      value={option.id}
                      checked={trackId === option.id}
                      onChange={() => setTrackId(option.id)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden
                      className="size-2.5 rounded-full"
                      style={{
                        background: `var(--color-${option.colourToken})`,
                      }}
                    />
                    {option.name}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-5">
              <legend className="text-fg mb-2 text-sm font-medium">
                Level
              </legend>
              <div className="border-border-default bg-bg inline-flex flex-wrap rounded-xl border p-1">
                {LEVELS.map((option) => (
                  <label
                    key={option.value}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm ${
                      level === option.value
                        ? 'bg-bg-raised text-fg font-semibold shadow-sm'
                        : 'text-fg-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="levelChoice"
                      value={option.value}
                      checked={level === option.value}
                      onChange={() => setLevel(option.value)}
                      className="sr-only"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="mt-5">
              <legend className="text-fg mb-2 text-sm font-medium">
                Format
              </legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {FORMATS.map((option) => (
                  <label
                    key={option.value}
                    className={`flex cursor-pointer gap-3 rounded-2xl border p-4 ${
                      !option.available
                        ? 'border-border-default bg-bg cursor-not-allowed opacity-60'
                        : type === option.value
                          ? 'border-accent ring-accent bg-bg ring-1'
                          : 'border-border-default bg-bg'
                    }`}
                  >
                    <input
                      type="radio"
                      name="formatChoice"
                      value={option.value}
                      checked={type === option.value}
                      disabled={!option.available}
                      onChange={() => setType(option.value)}
                      className="mt-0.5 size-4"
                    />
                    <span>
                      <span className="text-fg block text-sm font-semibold">
                        {option.name}
                      </span>
                      <span className="text-fg-muted block text-xs">
                        {option.hint}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          <section
            id="pricing"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <h2 className="font-display text-xl font-bold">Pricing</h2>
            <p className="text-fg-muted mt-1 text-sm">
              Stripe charges the buyer. You set the price here.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-fg mb-1.5 block text-sm font-medium">
                  Price
                </span>
                <span className="border-border-default bg-bg focus-within:border-accent flex items-center gap-2 rounded-xl border px-3 text-sm">
                  <span className="text-fg-subtle">$</span>
                  <input
                    name="amount"
                    inputMode="decimal"
                    value={price}
                    disabled={isFree}
                    onChange={(event) => setPrice(event.target.value)}
                    className="text-fg min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none disabled:opacity-50"
                    placeholder="0.00"
                  />
                  <span className="text-fg-subtle text-xs">USD</span>
                </span>
              </label>

              <label className="block">
                <span className="text-fg mb-1.5 block text-sm font-medium">
                  Was price
                </span>
                <span className="text-fg-muted mb-1.5 block text-xs">
                  Optional, shows a strike-through
                </span>
                <span className="border-border-default bg-bg focus-within:border-accent flex items-center gap-2 rounded-xl border px-3 text-sm">
                  <span className="text-fg-subtle">$</span>
                  <input
                    name="compareAtAmount"
                    inputMode="decimal"
                    disabled={isFree}
                    className="text-fg min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none disabled:opacity-50"
                    placeholder="0.00"
                  />
                </span>
              </label>
            </div>

            <div className="border-border-default mt-5 divide-y rounded-2xl border">
              <label className="flex items-center justify-between gap-4 p-4">
                <span>
                  <span className="text-fg block text-sm font-semibold">
                    Include in membership
                  </span>
                  <span className="text-fg-muted block text-xs">
                    Members can read it online. They pay 30% less to own it.
                  </span>
                </span>
                <input
                  type="checkbox"
                  name="membersIncluded"
                  checked={membersIncluded}
                  onChange={(event) => setMembersIncluded(event.target.checked)}
                  className="size-4 shrink-0"
                />
              </label>
              <label className="flex items-center justify-between gap-4 p-4">
                <span>
                  <span className="text-fg block text-sm font-semibold">
                    Make it free
                  </span>
                  <span className="text-fg-muted block text-xs">
                    Anyone with an account can claim it, like CertReady.
                  </span>
                </span>
                <input
                  type="checkbox"
                  name="isFree"
                  checked={isFree}
                  onChange={(event) => setIsFree(event.target.checked)}
                  className="size-4 shrink-0"
                />
              </label>
            </div>
          </section>

          <section
            id="files"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <h2 className="font-display text-xl font-bold">
              Files &amp; thumbnail
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              Add the main workbook, then an answer sheet or any extra PDFs.
              Buyers get every file in their Library.
            </p>

            {/*
              Uploading is deliberately not here, and this box says why
              rather than showing controls that would fail. A file is
              stored against a workbook, and this workbook does not exist
              until the draft is saved. Saving takes you straight to its
              page, where the upload already works.
            */}
            <div className="border-border-default mt-5 rounded-2xl border border-dashed p-5 text-center">
              <p className="text-fg text-sm font-semibold">
                Files are added once the draft exists
              </p>
              <p className="text-fg-muted mx-auto mt-1.5 max-w-md text-sm">
                A PDF has to belong to a workbook, so save this as a draft
                first. You land on its page, where the main workbook, an answer
                sheet, extra PDFs and the thumbnail are all waiting.
              </p>
            </div>

            <label className="border-border-default mt-4 flex items-center justify-between gap-4 rounded-2xl border p-4">
              <span>
                <span className="text-fg block text-sm font-semibold">
                  This workbook has an answer sheet
                </span>
                <span className="text-fg-muted block text-xs">
                  Buyers only. Members read the workbook online without it.
                </span>
              </span>
              <input
                type="checkbox"
                name="includesAnswerSheet"
                checked={includesAnswerSheet}
                onChange={(event) =>
                  setIncludesAnswerSheet(event.target.checked)
                }
                className="size-4 shrink-0"
              />
            </label>

            <p className="text-fg-muted mt-4 text-xs">
              Every PDF is virus-scanned before it goes live and stamped with
              the buyer&rsquo;s name when they download it.
            </p>
          </section>

          <section
            id="delivery"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <h2 className="font-display text-xl font-bold">
              Delivery &amp; protection
            </h2>
            <p className="text-fg-muted mt-1 text-sm">
              How buyers get their copy.
            </p>

            <div className="border-border-default mt-5 divide-y rounded-2xl border">
              <div className="flex items-center justify-between gap-4 p-4">
                <span>
                  <span className="text-fg block text-sm font-semibold">
                    Downloads per purchase
                  </span>
                  <span className="text-fg-muted block text-xs">
                    Store default is 5. Staff can reset it for a buyer.
                  </span>
                </span>
                <span className="border-border-default flex shrink-0 items-center gap-1 rounded-xl border p-1">
                  <button
                    type="button"
                    onClick={() => setDownloadLimit((n) => Math.max(1, n - 1))}
                    className="text-fg hover:bg-bg size-8 rounded-lg text-lg leading-none"
                    aria-label="One fewer download"
                  >
                    −
                  </button>
                  <span className="text-fg w-8 text-center text-sm font-semibold tabular-nums">
                    {downloadLimit}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDownloadLimit((n) => n + 1)}
                    className="text-fg hover:bg-bg size-8 rounded-lg text-lg leading-none"
                    aria-label="One more download"
                  >
                    +
                  </button>
                </span>
              </div>

              <label className="flex items-center justify-between gap-4 p-4">
                <span>
                  <span className="text-fg block text-sm font-semibold">
                    Stamp every page
                  </span>
                  <span className="text-fg-muted block text-xs">
                    Adds the buyer&rsquo;s name and order number to each page of
                    their copy.
                  </span>
                </span>
                <input
                  type="checkbox"
                  name="stampDownloads"
                  defaultChecked={defaults.stampDownloads}
                  className="size-4 shrink-0"
                />
              </label>
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-5 xl:sticky xl:top-6 xl:self-start">
          <div className="bg-navy-900 text-on-navy rounded-3xl p-5 shadow-sm">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-on-navy-subtle text-[0.68rem] font-semibold tracking-[0.16em] uppercase">
                Live store preview
              </p>
              <p className="text-on-navy-subtle text-xs">Updates as you type</p>
            </div>

            <div
              className="mt-4 flex aspect-[4/3] items-center justify-center rounded-2xl p-6"
              style={{
                background: track
                  ? `var(--color-${track.colourToken})`
                  : 'var(--color-navy-800, #16233d)',
              }}
            >
              <div className="bg-navy-900/25 w-28 rotate-[-6deg] rounded-lg p-3 shadow-lg ring-1 ring-white/20">
                <p className="text-on-navy text-[0.5rem] font-semibold tracking-[0.12em] uppercase">
                  Infotech Skills
                </p>
                <p className="text-on-navy mt-4 text-xs leading-tight font-bold">
                  {title.trim() || 'Your workbook title'}
                </p>
                <p className="text-on-navy-subtle mt-4 text-[0.45rem] tracking-[0.1em] uppercase">
                  {track?.name ?? 'Track'}
                </p>
              </div>
            </div>

            <p className="mt-4 text-base font-bold">
              {title.trim() || 'Your workbook title'}
            </p>
            <p className="text-on-navy-subtle mt-1 text-xs">
              {[
                track?.name,
                LEVELS.find((l) => l.value === level)?.label,
                includesAnswerSheet
                  ? 'Workbook + answer sheet'
                  : FORMATS.find((f) => f.value === type)?.name,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-on-navy-subtle mt-1 text-xs">
              Track cover shown until you add a thumbnail
            </p>

            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-lg font-bold tabular-nums">{priceLabel}</p>
              {membersIncluded && (
                <span className="bg-accent text-fg-on-accent rounded-full px-2.5 py-1 text-[0.68rem] font-semibold">
                  In membership
                </span>
              )}
            </div>
          </div>

          <div className="border-border-default bg-bg-raised rounded-3xl border p-5 shadow-sm">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-bold">
                Ready to publish?
              </h2>
              <p className="text-fg-muted text-sm tabular-nums">
                {doneCount} of {checklist.length}
              </p>
            </div>

            {/* The bar is one segment per item, so it reads as the same
                count the number beside it gives. */}
            <div
              className="mt-3 grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${checklist.length}, minmax(0, 1fr))`,
              }}
            >
              {checklist.map((item) => (
                <span
                  key={item.label}
                  aria-hidden
                  className={`h-1.5 rounded-full ${
                    item.done ? 'bg-success' : 'bg-border-default'
                  }`}
                />
              ))}
            </div>

            <ul className="mt-4 list-none space-y-2.5 p-0">
              {checklist.map((item) => (
                <li key={item.label} className="flex items-center gap-2.5">
                  <span
                    aria-hidden
                    className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs ${
                      item.done
                        ? 'bg-success text-fg-on-accent'
                        : 'border-border-default border'
                    }`}
                  >
                    {item.done ? '✓' : ''}
                  </span>
                  <span className="text-fg text-sm">
                    {item.label}
                    <span className="sr-only">
                      {item.done ? ' — done' : ' — still to do'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>

            <p className="text-fg-muted border-border-default mt-4 border-t pt-4 text-xs">
              Publishing is saved to the audit log under your name.
            </p>
          </div>
        </aside>
      </div>

      {state.error && (
        <p role="alert" className="text-danger mt-5 text-sm">
          {state.error}
        </p>
      )}
      {state.done && (
        <p role="status" className="text-success mt-5 text-sm">
          {state.done}
        </p>
      )}

      {/*
        A second Save draft at the foot, because the sections are long
        and the header scrolls away. The one in the header is the same
        button; both submit the same form.
      */}
      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <a href="/admin/products" className="text-fg-muted px-3 py-2 text-sm">
          Cancel
        </a>
        <button
          type="submit"
          disabled={pending}
          className="bg-accent text-fg-on-accent rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-60"
        >
          {pending ? 'Saving…' : 'Save draft'}
        </button>
      </div>
    </form>
  );
}
