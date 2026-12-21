'use client';

/**
 * new-workbook-form.tsx
 * The New workbook screen: seven sections, a live store preview, and a
 * checklist that says what is still missing before it can be published.
 * Called by: src/app/(admin)/admin/products/new/page.tsx.
 *
 * A client component in one piece because the preview and the checklist
 * read nearly every field. Splitting the sections into their own
 * components would mean lifting all of that state up here anyway and
 * passing it back down, which is the same coupling with more files.
 */

import {
  Bold,
  Check,
  GripVertical,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  LockKeyhole,
  MoreHorizontal,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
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
  { id: 'story', label: 'Product story' },
  { id: 'bonuses', label: 'Free bonuses', optional: true },
  { id: 'delivery', label: 'Delivery' },
] as const;

const STORY_BLOCKS = [
  ['Big promise', 'Sparkles'],
  ['Sound familiar?', 'Info'],
  ["What you'll be able to do", 'Check'],
  ["Who it's for — and who it's not for", 'Users'],
  ['How it works', 'List'],
  ['A note from the author', 'User'],
  ['Final push', 'Arrow'],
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
  const [description, setDescription] = useState('');
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const [trackId, setTrackId] = useState<string>(tracks[0]?.id ?? '');
  const [level, setLevel] = useState<string>('intermediate');
  const [type, setType] = useState<string>('pdf');
  const [price, setPrice] = useState('');
  const [compareAtPrice, setCompareAtPrice] = useState('');
  const [isFree, setIsFree] = useState(false);
  const [membersIncluded, setMembersIncluded] = useState(true);
  const [includesAnswerSheet, setIncludesAnswerSheet] = useState(false);
  const [downloadLimit, setDownloadLimit] = useState(defaults.downloadLimit);
  const [mainFile, setMainFile] = useState<File | null>(null);
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [previewImages, setPreviewImages] = useState<File[]>([]);
  const [uploadingAnswer, setUploadingAnswer] = useState(false);
  const [bonusEnabled, setBonusEnabled] = useState(false);
  const [stampDownloads, setStampDownloads] = useState(defaults.stampDownloads);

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
      /* A selected file completes the checklist locally; the existing
         scanner attaches it to the workbook once the draft has a slug. */
      { label: 'Upload the main workbook PDF', done: mainFile !== null },
      { label: 'Write a short summary', done: summary.trim() !== '' },
    ],
    [title, trackId, level, type, isFree, price, summary, mainFile],
  );
  const doneCount = checklist.filter((item) => item.done).length;

  const priceLabel = (() => {
    if (isFree) return 'Free';
    const value = Number(price.replace(/[$,\s]/g, ''));
    if (!price.trim() || !Number.isFinite(value)) return '$—';
    return `$${value.toFixed(2)}`;
  })();

  function formatDescription(prefix: string, suffix = prefix) {
    const element = descriptionRef.current;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const selected = description.slice(start, end) || 'text';
    const next = `${description.slice(0, start)}${prefix}${selected}${suffix}${description.slice(end)}`;
    setDescription(next);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(
        start + prefix.length,
        start + prefix.length + selected.length,
      );
    });
  }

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
      <input
        type="hidden"
        name="includesAnswerSheet"
        value={includesAnswerSheet ? 'true' : 'false'}
      />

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
            className="bg-accent/20 text-accent inline-flex cursor-not-allowed items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
          >
            <LockKeyhole className="size-4" aria-hidden />
            Publish
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {SECTIONS.map((section, index) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            className={`border-border-default inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium ${index === 0 ? 'bg-navy-900 text-on-navy border-navy-900' : 'bg-bg-raised text-fg hover:border-accent'}`}
          >
            <span
              className={`${index === 0 ? 'bg-accent text-fg-on-accent' : 'bg-bg-sunken text-fg'} inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold`}
            >
              {index + 1}
            </span>
            {section.label}
            {'optional' in section && section.optional && (
              <span className="text-fg-muted text-xs">Optional</span>
            )}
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
              <span className="border-border-default bg-bg block overflow-hidden rounded-xl border">
                <span className="border-border-default flex items-center gap-4 border-b px-3 py-2">
                  <button
                    type="button"
                    className="text-fg"
                    aria-label="Bold"
                    onClick={() => formatDescription('**')}
                  >
                    <Bold className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="text-fg"
                    aria-label="Italic"
                    onClick={() => formatDescription('*')}
                  >
                    <Italic className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="text-fg"
                    aria-label="Heading 2"
                    onClick={() => formatDescription('## ', '\n')}
                  >
                    <Heading2 className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="text-fg"
                    aria-label="Bulleted list"
                    onClick={() => formatDescription('- ', '\n')}
                  >
                    <List className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="text-fg"
                    aria-label="Insert link"
                    onClick={() => formatDescription('[', '](https://)')}
                  >
                    <Link2 className="size-4" />
                  </button>
                </span>
                <textarea
                  name="descriptionMd"
                  ref={descriptionRef}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={8}
                  className="text-fg min-h-48 w-full resize-y bg-transparent px-3 py-3 text-sm outline-none"
                  placeholder="What will buyers learn? Which labs are inside? Who is it for?"
                />
              </span>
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
                    value={compareAtPrice}
                    disabled={isFree}
                    onChange={(event) => setCompareAtPrice(event.target.value)}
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

            <div className="border-border-default mt-5 overflow-hidden rounded-2xl border">
              <div className="bg-bg-sunken flex items-center justify-between px-4 py-3 text-xs">
                <span className="text-fg-muted font-semibold tracking-wide">
                  PDF FILES · {1 + (answerFile ? 1 : 0) + extraFiles.length}
                </span>
                <span className="text-fg-muted">
                  Drag to change the order buyers see
                </span>
              </div>

              <div className="border-border-default flex items-center gap-3 border-t px-4 py-3">
                <GripVertical
                  className="text-fg-subtle size-4 shrink-0"
                  aria-hidden
                />
                <span className="bg-danger-subtle text-danger inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold">
                  PDF
                </span>
                <label className="min-w-0 flex-1 cursor-pointer">
                  <span className="text-fg block text-sm font-semibold">
                    Main workbook{' '}
                    <span className="bg-accent-subtle text-accent rounded-full px-2 py-0.5 text-[11px]">
                      Required
                    </span>
                  </span>
                  <span className="text-fg-muted block truncate text-xs">
                    {mainFile
                      ? `${mainFile.name} · ${(mainFile.size / 1024 / 1024).toFixed(1)} MB · v1.0`
                      : '[file-name].pdf · [size] · v1.0'}
                  </span>
                  <span
                    className={`mt-1 block text-xs font-medium ${mainFile ? 'text-success' : 'text-fg-subtle'}`}
                  >
                    {mainFile
                      ? '✓ Uploaded and scanned'
                      : 'Choose a PDF after saving the draft'}
                  </span>
                  <input
                    type="file"
                    name="mainWorkbook"
                    accept="application/pdf"
                    className="sr-only"
                    onChange={(event) =>
                      setMainFile(event.target.files?.[0] ?? null)
                    }
                  />
                </label>
                <span className="text-fg-muted hidden text-[10px] font-semibold tracking-wide sm:block">
                  WHO GETS IT
                </span>
                <select
                  className="border-border-default bg-bg text-fg hidden rounded-lg border px-2 py-2 text-xs sm:block"
                  defaultValue="members"
                >
                  <option value="members">Buyers and members</option>
                  <option value="buyers">Buyers only</option>
                </select>
                <button
                  type="button"
                  aria-label="More main workbook options"
                  className="border-border-default text-fg-muted rounded-lg border p-2"
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </div>

              <div className="border-border-default flex items-center gap-3 border-t px-4 py-3">
                <GripVertical
                  className="text-fg-subtle size-4 shrink-0"
                  aria-hidden
                />
                <span className="bg-accent-subtle text-accent inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold">
                  PDF
                </span>
                <label className="min-w-0 flex-1 cursor-pointer">
                  <span className="text-fg block text-sm font-semibold">
                    Answer sheet{' '}
                    <span className="bg-bg-sunken text-fg-muted rounded-full px-2 py-0.5 text-[11px]">
                      Optional
                    </span>
                  </span>
                  <span className="text-fg-muted block truncate text-xs">
                    {answerFile ? answerFile.name : '[file-name].pdf'}
                  </span>
                  {answerFile && uploadingAnswer ? (
                    <span className="text-accent mt-1 block text-xs font-medium">
                      Uploading · 64%
                    </span>
                  ) : (
                    <span className="text-fg-subtle mt-1 block text-xs">
                      Buyers receive it with the workbook
                    </span>
                  )}
                  {answerFile && uploadingAnswer && (
                    <span className="bg-border-default mt-1 block h-1.5 max-w-52 overflow-hidden rounded-full">
                      <span className="bg-accent block h-full w-[64%] rounded-full" />
                    </span>
                  )}
                  <input
                    type="file"
                    name="answerSheet"
                    accept="application/pdf"
                    className="sr-only"
                    onChange={(event) => {
                      setAnswerFile(event.target.files?.[0] ?? null);
                      setIncludesAnswerSheet(Boolean(event.target.files?.[0]));
                      setUploadingAnswer(Boolean(event.target.files?.[0]));
                    }}
                  />
                </label>
                <span className="text-fg-muted hidden text-[10px] font-semibold tracking-wide sm:block">
                  WHO GETS IT
                </span>
                <select
                  className="border-border-default bg-bg text-fg hidden rounded-lg border px-2 py-2 text-xs sm:block"
                  defaultValue="buyers"
                >
                  <option value="buyers">Buyers only</option>
                  <option value="members">Buyers and members</option>
                </select>
                <button
                  type="button"
                  aria-label="Remove answer sheet"
                  onClick={() => {
                    setAnswerFile(null);
                    setIncludesAnswerSheet(false);
                    setUploadingAnswer(false);
                  }}
                  className="border-border-default text-fg-muted rounded-lg border p-2"
                >
                  <X className="size-4" />
                </button>
              </div>

              <label className="border-accent/30 bg-accent-subtle/30 text-accent m-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-3 text-sm font-semibold">
                <Plus className="size-4" /> Add another PDF{' '}
                <span className="text-fg-muted font-normal">
                  lab files, templates, bonus chapter
                </span>
                <input
                  type="file"
                  name="extraFiles"
                  accept="application/pdf"
                  multiple
                  className="sr-only"
                  onChange={(event) =>
                    setExtraFiles(Array.from(event.target.files ?? []))
                  }
                />
              </label>
              {extraFiles.length > 0 && (
                <p className="text-fg-muted px-4 pb-3 text-xs">
                  {extraFiles.map((file) => file.name).join(' · ')}
                </p>
              )}
            </div>

            <div className="border-border-default mt-4 flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center">
              <label className="border-accent/40 bg-accent-subtle/20 text-accent flex min-h-36 w-32 shrink-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center text-xs font-semibold">
                {thumbnail ? (
                  <span className="text-fg truncate px-2">
                    {thumbnail.name}
                  </span>
                ) : (
                  <>
                    <ImagePlus className="size-6" />
                    <span>Add image</span>
                  </>
                )}
                <input
                  type="file"
                  name="thumbnail"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) =>
                    setThumbnail(event.target.files?.[0] ?? null)
                  }
                />
              </label>
              <div className="min-w-0">
                <p className="text-fg text-sm font-semibold">
                  Thumbnail{' '}
                  <span className="bg-bg-sunken text-fg-muted rounded-full px-2 py-0.5 text-[11px]">
                    Optional
                  </span>
                </p>
                <p className="text-fg-muted mt-1 text-sm">
                  Shown on the store, in the cart and in buyers&apos; Libraries.
                  JPG, PNG or WebP, portrait 3 : 4, at least 900 × 1200.
                </p>
                <p className="bg-accent-subtle text-accent mt-2 rounded-lg px-3 py-2 text-xs">
                  ⓘ{' '}
                  {thumbnail
                    ? 'Thumbnail ready to upload after the draft is saved.'
                    : 'No image yet, so we use a cover made from the track colour.'}
                </p>
              </div>
            </div>

            <div className="border-border-default mt-4 flex items-center justify-between gap-4 rounded-2xl border p-4">
              <span className="flex items-center gap-3">
                <span className="bg-bg-sunken text-fg-muted inline-flex size-10 items-center justify-center rounded-xl">
                  <ImagePlus className="size-5" />
                </span>
                <span>
                  <span className="text-fg block text-sm font-semibold">
                    Preview pages
                  </span>
                  <span className="text-fg-muted block text-xs">
                    Optional · up to 4 images so shoppers can peek inside
                    {previewImages.length > 0
                      ? ` · ${previewImages.length} selected`
                      : ''}
                  </span>
                </span>
              </span>
              <label className="border-border-default bg-bg text-fg cursor-pointer rounded-lg border px-3 py-2 text-xs font-semibold">
                Add images
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="sr-only"
                  onChange={(event) =>
                    setPreviewImages(
                      Array.from(event.target.files ?? []).slice(0, 4),
                    )
                  }
                />
              </label>
            </div>

            <p className="text-fg-muted mt-4 text-xs">
              Every PDF is virus-scanned before it goes live and stamped with
              the buyer&rsquo;s name when they download it.
            </p>
          </section>

          <section
            id="story"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold">
                  Product story
                </h2>
                <p className="text-fg-muted mt-1 text-sm">
                  The longer, persuasive part of the product page — who
                  it&apos;s for, what they&apos;ll be able to do, and why it
                  works. Different from the short summary at the top.
                </p>
              </div>
              <span className="bg-accent-subtle text-accent shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
                Recommended
              </span>
            </div>
            <div className="border-accent/20 bg-accent-subtle/30 mt-5 flex flex-col justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center">
              <span className="text-accent flex items-center gap-3 text-sm">
                <Sparkles className="size-5 shrink-0" /> Start from our proven
                layout. Fill in the blocks you need — empty ones don&apos;t show
                on the store.
              </span>
              <button
                type="button"
                className="bg-navy-900 text-on-navy shrink-0 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Open the story editor
              </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {STORY_BLOCKS.map(([label, icon]) => (
                <button
                  key={label}
                  type="button"
                  className="border-border-default bg-bg text-fg hover:border-accent flex items-center justify-between gap-3 rounded-xl border px-4 py-4 text-left text-sm font-semibold"
                >
                  <span className="flex items-center gap-3">
                    <span className="bg-accent-subtle text-accent inline-flex size-8 items-center justify-center rounded-lg">
                      {icon === 'Sparkles' ? (
                        <Sparkles className="size-4" />
                      ) : icon === 'Check' ? (
                        <Check className="size-4" />
                      ) : icon === 'List' ? (
                        <List className="size-4" />
                      ) : icon === 'Arrow' ? (
                        <span aria-hidden>→</span>
                      ) : (
                        <span aria-hidden>i</span>
                      )}
                    </span>
                    {label}
                  </span>
                  <span className="text-accent text-xs">Write</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="text-accent mt-4 text-sm font-semibold underline underline-offset-2"
            >
              Or copy the story from another workbook and change the words.
            </button>
          </section>

          <section
            id="bonuses"
            className="border-border-default bg-bg-raised rounded-3xl border p-6 shadow-sm"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold">Free bonuses</h2>
                <p className="text-fg-muted mt-1 text-sm">
                  Optional. Give extra ebooks free with this workbook — for
                  example a $29 workbook that comes with $160 of bonus ebooks.
                </p>
              </div>
              <label className="text-fg-muted flex shrink-0 items-center gap-2 text-sm">
                {bonusEnabled ? 'On' : 'Off'}
                <input
                  type="checkbox"
                  checked={bonusEnabled}
                  onChange={(event) => setBonusEnabled(event.target.checked)}
                  className="sr-only"
                />
                <span
                  className={`relative inline-flex h-7 w-12 rounded-full p-1 transition-colors ${bonusEnabled ? 'bg-accent' : 'bg-border-default'}`}
                >
                  <span
                    className={`size-5 rounded-full bg-white shadow transition-transform ${bonusEnabled ? 'translate-x-5' : ''}`}
                  />
                </span>
              </label>
            </div>
            <div className="border-warning/50 bg-warning/5 mt-5 grid grid-cols-1 gap-5 rounded-2xl border border-dashed p-5 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center">
              <div
                className="flex min-h-32 shrink-0 items-end justify-center gap-1"
                aria-hidden
              >
                <div className="relative h-32 w-40">
                  {[
                    {
                      title: 'Power BI\nDashboard Builder',
                      tag: 'DATA',
                      color: '#aee7fb',
                      rotate: '-rotate-[8deg]',
                      x: 'left-1',
                    },
                    {
                      title: 'SQL\nPerformance',
                      tag: 'DATA',
                      color: '#203ca8',
                      rotate: '-rotate-1',
                      x: 'left-11',
                    },
                    {
                      title: 'DAX Formula\nCheat Sheet',
                      tag: 'FREE BONUS',
                      color: '#ffbf1f',
                      rotate: 'rotate-[8deg]',
                      x: 'left-[5.5rem]',
                    },
                  ].map((book) => (
                    <div
                      key={book.title}
                      className={`absolute top-3 ${book.x} ${book.rotate} flex h-28 w-[4.1rem] flex-col rounded-md border-l-[5px] border-black/10 p-1.5 shadow-lg`}
                      style={{ backgroundColor: book.color }}
                    >
                      <span className="text-[5px] leading-tight font-extrabold tracking-[0.08em] text-slate-900">
                        INFOTECH
                        <br />
                        SKILLS
                      </span>
                      <span className="mt-4 whitespace-pre-line text-[9px] leading-[1.05] font-extrabold text-slate-950">
                        {book.title}
                      </span>
                      <span className="mt-auto text-[5px] font-bold tracking-widest text-slate-900">
                        {book.tag}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-fg text-base font-bold">No bonuses yet</h3>
                <p className="text-fg-muted mt-1 text-sm">
                  Switch this on to add as many bonus ebooks as you like. Upload
                  new ones, reuse ones you&apos;ve added before, or give a store
                  workbook free.
                </p>
                <button
                  type="button"
                  className="bg-warning text-fg mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
                >
                  <Plus className="size-4" /> Add bonus ebooks
                </button>
              </div>
            </div>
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
                  checked={stampDownloads}
                  onChange={(event) => setStampDownloads(event.target.checked)}
                  className="size-4 shrink-0"
                />
              </label>
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-5 xl:sticky xl:top-6 xl:self-start">
          <div className="bg-navy-900 text-on-navy rounded-[2rem] p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-accent text-sm font-semibold tracking-[0.12em] uppercase">
                Live store preview
              </p>
              <p className="text-on-navy-subtle text-sm">Updates as you type</p>
            </div>

            <div
              className="mt-4 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[1.5rem] p-4 sm:p-6"
              style={{
                background: track
                  ? `var(--color-${track.colourToken})`
                  : 'var(--color-navy-800, #16233d)',
              }}
            >
              <div className="bg-[#347cf0] relative flex aspect-[0.67] w-[38%] max-w-48 min-w-32 rotate-[-4deg] flex-col overflow-hidden rounded-[0.9rem] border-l-[0.65rem] border-[#2866c6] px-3 py-4 shadow-2xl sm:px-4 sm:py-5">
                <p className="text-white/90 text-[0.55rem] font-bold tracking-[0.12em] uppercase sm:text-[0.65rem]">
                  Infotech Skills
                </p>
                <p className="text-white/85 mt-auto mb-auto line-clamp-4 text-base leading-[1.02] font-extrabold sm:text-xl">
                  {title.trim() || 'Your workbook title'}
                </p>
                <p className="text-white/90 text-[0.5rem] font-semibold tracking-[0.1em] uppercase sm:text-[0.6rem]">
                  {track?.name ?? 'Track'}
                </p>
              </div>
            </div>

            <p className="mt-4 text-base font-bold">
              {title.trim() || 'Your workbook title'}
            </p>
            <p className="text-on-navy-subtle mt-1 text-xs leading-snug sm:text-sm">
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
            <p className="text-on-navy-subtle mt-1 text-xs sm:text-sm">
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
