'use client';

/**
 * product-file-slots.tsx
 * The files a buyer receives, as slots on the Files tab.
 * Called by: (admin)/admin/products/[slug]/page.tsx.
 *
 * A release used to be a workbook and perhaps an answer sheet, and the
 * tab said so in two fixed boxes. The design asks for a list: the two
 * named files, then as many extras as staff want to add, in the order
 * buyers get them, each with who it is for.
 *
 * The two named slots are always drawn, filled or not, because an empty
 * slot is the clearest way to say a workbook has no file yet - which is
 * the state that takes money and delivers nothing. An empty answer-sheet
 * slot explains where one comes from rather than offering a button,
 * since it is uploaded with a release and not on its own.
 */

import { cn } from 'cn';
import { useActionState, useId, useRef, useState } from 'react';
import {
  removeVersionFileAction,
  reorderVersionFilesAction,
  setVersionFileAudienceAction,
} from '../actions';

export interface ReleaseFile {
  id: string;
  role: 'workbook' | 'answer_sheet' | 'extra';
  label: string;
  filename: string;
  fileSizeBytes: number | null;
  audience: 'buyers_and_members' | 'buyers_only';
}

/** Bytes as staff read them, not as a disk reports them. */
function size(bytes: number | null): string {
  if (bytes === null) return '';

  const mb = bytes / (1024 * 1024);

  if (mb >= 1) return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;

  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const ROLE_LABEL = {
  workbook: 'Main workbook',
  answer_sheet: 'Answer sheet',
  extra: '',
} as const;

function Badge({
  tone,
  children,
}: {
  tone: 'required' | 'optional' | 'missing';
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-medium',
        tone === 'required' && 'bg-accent-subtle text-accent',
        tone === 'optional' && 'bg-bg-sunken text-fg-muted',
        tone === 'missing' && 'bg-warm-subtle text-warm',
      )}
    >
      {children}
    </span>
  );
}

/** Who gets one file. Submits on change; there is nothing else to press. */
function AudiencePicker({
  file,
  disabled,
}: {
  file: ReleaseFile;
  disabled: boolean;
}) {
  const [, save, saving] = useActionState(setVersionFileAudienceAction, {});
  const id = useId();

  return (
    <form action={save} className="shrink-0">
      <input type="hidden" name="fileId" value={file.id} />
      <label htmlFor={id} className="sr-only">
        Who gets {file.label || file.filename}
      </label>
      <select
        id={id}
        name="audience"
        defaultValue={file.audience}
        disabled={disabled || saving}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="border-border-default bg-bg text-fg rounded-lg border px-2 py-1 text-xs disabled:opacity-60"
      >
        <option value="buyers_and_members">Buyers and members</option>
        <option value="buyers_only">Buyers only</option>
      </select>
    </form>
  );
}

/** The whole order with one file shifted by one place. */
function moved(ids: string[], fileId: string, by: number): string[] {
  const from = ids.indexOf(fileId);
  const to = from + by;

  if (from < 0 || to < 0 || to >= ids.length) return ids;

  const next = [...ids];
  const [lifted] = next.splice(from, 1);

  if (lifted) next.splice(to, 0, lifted);

  return next;
}

/**
 * One row of the list, whether or not anything is in it.
 *
 * Top-level, not nested inside the card: a component declared inside
 * another is a new type on every render, so React unmounts and remounts
 * it - which would throw away the pending state of the audience picker
 * inside it every time anything on the card changed.
 *
 * `kind`, not `role`: on a JSX element `role` is the ARIA attribute, and
 * naming a prop after it invites both the reader and the linter to treat
 * a workbook as an accessibility role.
 */
function FileRow({
  file,
  kind,
  required,
  index,
  order,
  reorder,
  reordering,
  remove,
  removing,
}: {
  file: ReleaseFile | null;
  kind: 'workbook' | 'answer_sheet' | 'extra';
  required: boolean;
  index: number;
  /** Every file id in the release, in order, for the move buttons. */
  order: string[];
  reorder: (payload: FormData) => void;
  reordering: boolean;
  remove: (payload: FormData) => void;
  removing: boolean;
}) {
  const name = file
    ? file.role === 'extra'
      ? file.label || file.filename
      : ROLE_LABEL[file.role]
    : ROLE_LABEL[kind];

  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-xl border p-3',
        file
          ? 'border-border-default bg-bg-sunken'
          : 'border-border-default border-dashed',
      )}
    >
      <span className="text-fg-subtle w-5 shrink-0 text-center text-xs tabular-nums">
        {file ? index + 1 : '—'}
      </span>

      <span className="min-w-0 flex-1">
        <span className="text-fg block truncate text-sm font-medium">
          {name}
        </span>
        <span className="text-fg-muted block truncate text-xs">
          {file
            ? [file.filename, size(file.fileSizeBytes)]
                .filter(Boolean)
                .join(' · ')
            : kind === 'answer_sheet'
              ? 'Added with a release, beside the workbook'
              : 'Upload a release to add one'}
        </span>
      </span>

      {required && !file && <Badge tone="missing">Required · missing</Badge>}
      {required && file && <Badge tone="required">Required</Badge>}
      {!required && <Badge tone="optional">Optional</Badge>}

      {file && <AudiencePicker file={file} disabled={removing} />}

      {/*
        Each control is its own small form rather than one form around
        the list, because forms cannot be nested.
      */}
      {file && (
        <span className="flex shrink-0 items-center gap-1">
          <form action={reorder}>
            <input
              type="hidden"
              name="order"
              value={moved(order, file.id, -1).join(',')}
            />
            <button
              type="submit"
              disabled={index === 0 || reordering}
              aria-label={`Move ${name} up`}
              className="border-border-default text-fg-muted hover:text-fg rounded-lg border px-2 py-1 text-xs disabled:opacity-40"
            >
              ↑
            </button>
          </form>
          <form action={reorder}>
            <input
              type="hidden"
              name="order"
              value={moved(order, file.id, 1).join(',')}
            />
            <button
              type="submit"
              disabled={index === order.length - 1 || reordering}
              aria-label={`Move ${name} down`}
              className="border-border-default text-fg-muted hover:text-fg rounded-lg border px-2 py-1 text-xs disabled:opacity-40"
            >
              ↓
            </button>
          </form>
          {file.role === 'extra' && (
            <form action={remove}>
              <input type="hidden" name="fileId" value={file.id} />
              <button
                type="submit"
                disabled={removing}
                className="text-danger hover:bg-bg rounded-lg px-2 py-1 text-xs disabled:opacity-40"
              >
                Remove
              </button>
            </form>
          )}
        </span>
      )}
    </li>
  );
}

export function ProductFileSlots({
  slug,
  files,
  hasRelease,
}: {
  slug: string;
  files: ReleaseFile[];
  /** No release at all: nothing can be added to it yet. */
  hasRelease: boolean;
}) {
  const workbook = files.find((file) => file.role === 'workbook') ?? null;
  const answerSheet =
    files.find((file) => file.role === 'answer_sheet') ?? null;

  const [reorderState, reorder, reordering] = useActionState(
    reorderVersionFilesAction,
    {},
  );
  const [removeState, remove, removing] = useActionState(
    removeVersionFileAction,
    {},
  );

  /* The add form, which carries bytes and therefore needs progress. */
  const formRef = useRef<HTMLFormElement>(null);
  const [adding, setAdding] = useState(false);
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  function add(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setMessage(null);
    setAdding(true);
    setPercent(0);

    /*
     * XMLHttpRequest, not fetch: only this reports upload progress, and
     * a lab file can be tens of megabytes over a hotel connection. The
     * release and thumbnail uploads do the same.
     */
    const request = new XMLHttpRequest();
    request.open('POST', `/api/admin/products/${slug}/files`);

    request.upload.onprogress = (progress) => {
      if (progress.lengthComputable)
        setPercent(Math.round((progress.loaded / progress.total) * 100));
    };

    request.onerror = () => {
      setMessage('The file did not reach the server.');
      setAdding(false);
    };

    request.onload = () => {
      let data: { error?: string } = {};

      try {
        data = JSON.parse(request.responseText) as { error?: string };
      } catch {
        data = {};
      }

      if (request.status < 200 || request.status >= 300) {
        setMessage(data.error ?? 'The file was refused.');
      } else {
        formRef.current?.reset();
        setOpen(false);
        /*
         * A full reload, not a router refresh. The new row comes from
         * the server along with the count and the order, and the upload
         * form holds a File that cannot survive a re-render anyway.
         */
        window.location.reload();
      }

      setAdding(false);
    };

    request.send(new FormData(event.currentTarget));
  }

  /* The order the move buttons rearrange, as ids. */
  const order = files.map((file) => file.id);

  return (
    <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-accent text-[11px] font-semibold tracking-[0.18em] uppercase">
          PDF files · {files.length}
        </p>
      </div>
      <p className="text-fg-muted mb-4 text-sm">
        Buyers get every file, in this order.
      </p>

      <ul className="flex flex-col gap-2">
        {/*
          In the order buyers receive them, which is what the line above
          promises. Drawing the two named files in fixed places instead
          would have the card number a reordered list 2, 1 while showing
          it 1, 2.
        */}
        {files.map((file, index) => (
          <FileRow
            key={file.id}
            file={file}
            kind={file.role}
            required={file.role === 'workbook'}
            index={index}
            order={order}
            reorder={reorder}
            reordering={reordering}
            remove={remove}
            removing={removing}
          />
        ))}

        {/*
          Empty slots last, and only for the two files a release is
          expected to have. They hold no place in the order - there is
          nothing to order - so they are drawn after it.
        */}
        {!workbook && (
          <FileRow
            file={null}
            kind="workbook"
            required
            index={0}
            order={order}
            reorder={reorder}
            reordering={reordering}
            remove={remove}
            removing={removing}
          />
        )}

        {!answerSheet && (
          <FileRow
            file={null}
            kind="answer_sheet"
            required={false}
            index={0}
            order={order}
            reorder={reorder}
            reordering={reordering}
            remove={remove}
            removing={removing}
          />
        )}
      </ul>

      {(reorderState.error || removeState.error) && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {reorderState.error ?? removeState.error}
        </p>
      )}

      {open ? (
        <form
          ref={formRef}
          onSubmit={add}
          className="border-border-default mt-3 flex flex-col gap-3 rounded-xl border border-dashed p-3"
        >
          <label>
            <span className="text-fg mb-1 block text-sm font-medium">
              What is it?
            </span>
            <input
              required
              name="label"
              maxLength={80}
              className="border-border-default bg-bg text-fg w-full rounded-lg border px-3 py-2 text-sm"
              placeholder="e.g. Lab files, Template pack, Bonus chapter"
            />
          </label>

          <label>
            <span className="text-fg mb-1 block text-sm font-medium">
              Who gets it?
            </span>
            <select
              name="audience"
              defaultValue="buyers_and_members"
              className="border-border-default bg-bg text-fg w-full rounded-lg border px-3 py-2 text-sm"
            >
              <option value="buyers_and_members">Buyers and members</option>
              <option value="buyers_only">Buyers only</option>
            </select>
          </label>

          <input
            required
            type="file"
            name="file"
            accept="application/pdf,.pdf"
            className="text-fg-muted text-sm"
          />

          {adding && (
            <p className="text-fg-muted text-xs" aria-live="polite">
              Uploading… {percent}%
            </p>
          )}

          {message && (
            <p role="alert" className="text-danger text-sm">
              {message}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-fg-muted px-3 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={adding}
              className="bg-accent text-fg-on-accent rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              {adding ? 'Uploading…' : 'Add the file'}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={!hasRelease}
          className="border-border-default text-fg hover:border-accent mt-3 w-full rounded-xl border border-dashed px-3 py-3 text-sm disabled:opacity-50"
        >
          + Add another PDF
          <span className="text-fg-muted ml-1 text-xs">
            lab files, templates, bonus chapter
          </span>
        </button>
      )}

      {!hasRelease && (
        <p className="text-fg-muted mt-2 text-xs">
          Upload the main workbook first — extras are added to a release.
        </p>
      )}
    </section>
  );
}
