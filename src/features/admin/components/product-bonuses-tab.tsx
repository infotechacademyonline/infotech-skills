'use client';

/**
 * product-bonuses-tab.tsx
 * The Free bonuses tab: the switches, the list, the editor, the rail.
 * Called by: the admin product page, on ?tab=bonuses.
 *
 * This tab brings its own right-hand rail - "what buyers see", and the
 * two guidance cards - so the page gives it the full width and the
 * usual product aside stands down, the same arrangement the story tab
 * uses.
 *
 * The switches each post on their own rather than waiting for a save
 * button, because that is what the design shows and because there is
 * nothing to lose track of: one toggle is one fact. An unchecked box
 * sends NOTHING in a FormData, so each toggle also posts a hidden
 * marker saying it was on the form - otherwise "off" and "not on this
 * form" arrive as the same absence, and the action cannot tell a switch
 * that was turned off from one that was never drawn.
 *
 * Covers are the generated book design the rest of the shop uses, drawn
 * from the ebook's own id so one ebook keeps one cover everywhere. A
 * store workbook given away keeps its own cover, which is the point of
 * giving away a thing that already exists.
 */

import {
  useActionState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import { ProductCover } from '@/features/catalog/components/product-cover';
import { formatCents } from '@/lib/money';
import {
  addBonusEbookAction,
  addBonusWorkbookAction,
  removeBonusAction,
  reorderBonusesAction,
  saveBonusEbookAction,
  saveBonusSettingsAction,
} from '../actions';

export interface BonusTabRow {
  id: string;
  kind: 'ebook' | 'store_workbook';
  title: string;
  oneLiner: string;
  worthCents: number | null;
  ebookId: string | null;
  productSlug: string | null;
  filename: string | null;
  fileSizeBytes: number | null;
  alsoOnOtherProducts: number;
}

export interface BonusTabSettings {
  enabled: boolean;
  audience: 'buyers_only' | 'buyers_and_members';
  showWorth: boolean;
  endsAt: string | null;
  revokeOnRefund: boolean;
}

export interface LibraryOption {
  id: string;
  title: string;
  worthCents: number | null;
  usedOnProducts: number;
}

export interface GiveableOption {
  id: string;
  title: string;
  slug: string;
}

/** Bytes as the row shows them. */
function size(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The list with one row moved, or the same list when it cannot move. */
function moved(ids: string[], id: string, by: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + by;

  if (from === -1 || to < 0 || to >= ids.length) return ids;

  const next = [...ids];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row as string);

  return next;
}

/** The list with one row dropped at another's position. */
function dropped(ids: string[], dragged: string, onto: string): string[] {
  if (dragged === onto) return ids;

  const from = ids.indexOf(dragged);
  const to = ids.indexOf(onto);

  if (from === -1 || to === -1) return ids;

  const next = [...ids];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row as string);

  return next;
}

function Badge({
  kind,
  alsoOn,
}: {
  kind: 'ebook' | 'store_workbook';
  alsoOn: number;
}) {
  if (kind === 'store_workbook') {
    return (
      <span className="bg-accent-subtle text-accent rounded px-1.5 py-0.5 text-xs font-medium">
        Store workbook
      </span>
    );
  }

  /*
   * "Uploaded PDF" and "Bonus library" are the same row in the same
   * table. What makes it library-ish is that something else is also
   * giving it away - so the badge is counted, never stored, and cannot
   * drift from the truth.
   */
  return alsoOn > 0 ? (
    <span className="bg-warm-subtle text-warning rounded px-1.5 py-0.5 text-xs font-medium">
      Bonus library
    </span>
  ) : (
    <span className="bg-accent-subtle text-accent rounded px-1.5 py-0.5 text-xs font-medium">
      Uploaded PDF
    </span>
  );
}

/** A toggle that posts by itself, with the marker that makes off real. */
function Switch({
  slug,
  name,
  on,
  label,
}: {
  slug: string;
  name: string;
  on: boolean;
  label: string;
}) {
  const [, save, saving] = useActionState(saveBonusSettingsAction, {});
  const id = useId();

  return (
    <form action={save} className="flex items-center">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name={`${name}Submitted`} value="1" />
      {/* Checked means the box posts its value; unchecked posts nothing. */}
      <input
        id={id}
        type="checkbox"
        name={name}
        defaultChecked={on}
        className="peer sr-only"
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        disabled={saving}
      />
      <label
        htmlFor={id}
        aria-label={label}
        className="bg-border-strong peer-checked:bg-accent peer-focus-visible:ring-accent-ring relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
      >
        <span className="ml-0.5 size-5 rounded-full bg-white transition-transform peer-checked:translate-x-5" />
      </label>
    </form>
  );
}

/** One row of the bonus list. Lifted out so its state survives a render. */
function BonusRow({
  slug,
  row,
  position,
  currency,
  editing,
  onEdit,
  onMove,
  onDragStart,
  onDropOn,
}: {
  slug: string;
  row: BonusTabRow;
  position: number;
  currency: string;
  editing: boolean;
  onEdit: () => void;
  onMove: (by: -1 | 1) => void;
  onDragStart: () => void;
  onDropOn: () => void;
}) {
  const [removeState, remove, removing] = useActionState(removeBonusAction, {});

  const meta =
    row.kind === 'store_workbook'
      ? 'Store workbook · uses its own files and store price'
      : row.alsoOnOtherProducts > 0
        ? `From your bonus library · also in ${row.alsoOnOtherProducts} other workbook${row.alsoOnOtherProducts === 1 ? '' : 's'}`
        : [row.filename, size(row.fileSizeBytes)].filter(Boolean).join(' · ');

  return (
    <li
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        onDropOn();
      }}
      className={`flex items-center gap-3 px-4 py-3 ${
        editing ? 'bg-accent-subtle/40' : ''
      }`}
    >
      <span
        draggable
        onDragStart={onDragStart}
        aria-hidden="true"
        className="text-fg-subtle cursor-grab select-none active:cursor-grabbing"
      >
        ⠿
      </span>

      <span className="text-fg-subtle w-6 text-xs tabular-nums">
        {String(position).padStart(2, '0')}
      </span>

      <span className="w-10 shrink-0">
        <ProductCover
          slug={row.productSlug ?? row.ebookId ?? row.id}
          title={row.title}
          type="pdf"
          className="w-10 rounded"
        />
      </span>

      <span className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onEdit}
          className="text-fg hover:text-accent block text-left text-sm font-medium"
        >
          {row.title}
        </button>
        <span className="mt-1 flex flex-wrap items-center gap-2">
          <Badge kind={row.kind} alsoOn={row.alsoOnOtherProducts} />
        </span>
        {meta && (
          <span className="text-fg-muted mt-1 block text-xs">{meta}</span>
        )}
      </span>

      <span className="w-24 shrink-0 text-right">
        {row.worthCents === null ? (
          <span className="text-danger text-xs font-medium">
            Add a worth price
          </span>
        ) : (
          <span className="text-fg text-sm tabular-nums">
            {formatCents(row.worthCents, currency)}
          </span>
        )}
        {row.kind === 'store_workbook' && (
          <span
            className="text-fg-subtle ml-1 text-xs"
            title="A store workbook uses its own price"
          >
            🔒
          </span>
        )}
      </span>

      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onMove(-1)}
          aria-label={`Move ${row.title} up`}
          className="text-fg-muted hover:text-fg hover:bg-bg-sunken rounded px-1.5 py-1 text-xs"
        >
          ↑
        </button>
        <button
          type="button"
          onClick={() => onMove(1)}
          aria-label={`Move ${row.title} down`}
          className="text-fg-muted hover:text-fg hover:bg-bg-sunken rounded px-1.5 py-1 text-xs"
        >
          ↓
        </button>
        <form action={remove}>
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="bonusId" value={row.id} />
          <button
            type="submit"
            disabled={removing}
            aria-label={`Remove ${row.title}`}
            className="text-danger hover:bg-danger/10 rounded px-1.5 py-1 text-xs disabled:opacity-50"
          >
            🗑
          </button>
        </form>
      </span>

      {removeState.error && (
        <span className="text-danger text-xs">{removeState.error}</span>
      )}
    </li>
  );
}

/** The panel that edits one library ebook, and so edits it everywhere. */
function EbookEditor({
  slug,
  row,
  position,
  onClose,
}: {
  slug: string;
  row: BonusTabRow;
  position: number;
  onClose: () => void;
}) {
  const [state, save, saving] = useActionState(saveBonusEbookAction, {});
  const [line, setLine] = useState(row.oneLiner);

  useEffect(() => {
    if (state.done && !state.error) onClose();
  }, [state.done, state.error, onClose]);

  return (
    <form
      action={save}
      className="border-border-default bg-bg-sunken rounded-xl border p-4"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="ebookId" value={row.ebookId ?? ''} />

      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="text-fg text-sm font-semibold">
          Bonus {String(position).padStart(2, '0')} · {row.title}
        </h3>
        <span className="bg-accent-subtle text-accent rounded px-2 py-0.5 text-xs font-medium">
          Editing
        </span>
      </div>

      <div className="flex gap-4">
        <div className="w-28 shrink-0">
          <ProductCover
            slug={row.ebookId ?? row.id}
            title={row.title}
            type="pdf"
            className="w-28 rounded"
          />
          <p className="text-fg-subtle mt-2 text-center text-xs">
            Cover made from the title
          </p>
        </div>

        <div className="min-w-0 flex-1 space-y-4">
          <label className="block">
            <span className="text-fg mb-1 block text-sm font-medium">
              Title
            </span>
            <input
              name="title"
              defaultValue={row.title}
              required
              maxLength={80}
              className="border-border-default bg-bg text-fg focus:border-accent w-full rounded-lg border px-3 py-2 text-sm outline-none"
            />
          </label>

          <label className="block">
            <span className="text-fg mb-1 flex items-baseline justify-between text-sm font-medium">
              One line — what it helps with
              <span className="text-fg-subtle text-xs tabular-nums">
                {line.length} / 90
              </span>
            </span>
            <input
              name="oneLiner"
              value={line}
              onChange={(event) => setLine(event.target.value)}
              maxLength={90}
              placeholder="e.g. Turn your projects into case studies employers read"
              className="border-border-default bg-bg text-fg focus:border-accent w-full rounded-lg border px-3 py-2 text-sm outline-none"
            />
          </label>

          <label className="block">
            <span className="text-fg mb-1 block text-sm font-medium">
              Worth
            </span>
            <div className="flex items-center gap-2">
              <span className="text-fg-muted text-sm">$</span>
              <input
                name="worth"
                defaultValue={
                  row.worthCents === null
                    ? ''
                    : (row.worthCents / 100).toFixed(2)
                }
                inputMode="decimal"
                placeholder="0"
                className={`border-border-default bg-bg text-fg focus:border-accent w-28 rounded-lg border px-3 py-2 text-sm outline-none ${
                  row.worthCents === null ? 'border-danger' : ''
                }`}
              />
            </div>
            {row.worthCents === null && (
              <span className="text-danger mt-1 block text-xs">
                Add a worth price
              </span>
            )}
            <span className="text-fg-muted mt-1 block text-xs">
              The price it really sells for on its own.
            </span>
          </label>

          <div>
            <span className="text-fg mb-1 block text-sm font-medium">File</span>
            <p className="border-border-default bg-bg text-fg-muted rounded-lg border px-3 py-2 text-sm">
              {row.filename ?? '—'}
            </p>
            <span className="text-fg-muted mt-1 block text-xs">
              Stamped with the buyer’s name like the workbook.
            </span>
          </div>

          {state.error && <p className="text-danger text-sm">{state.error}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="text-fg-muted hover:text-fg rounded-lg px-3 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bg-navy-900 text-on-navy rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save bonus'}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

export function ProductBonusesTab({
  slug,
  currency,
  workbookPriceCents,
  bonuses,
  settings,
  library,
  giveable,
}: {
  slug: string;
  currency: string;
  workbookPriceCents: number | null;
  bonuses: BonusTabRow[];
  settings: BonusTabSettings;
  library: LibraryOption[];
  giveable: GiveableOption[];
}) {
  const [order, setOrder] = useState(() => bonuses.map((b) => b.id));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState<'upload' | 'library' | 'store' | null>(
    null,
  );
  const dragged = useRef<string | null>(null);
  const [, reorder] = useActionState(reorderBonusesAction, {});
  /*
   * The reorder is the one action here not attached to a form: a drag
   * and the arrow buttons both have to post without one. An action from
   * useActionState called outside a transition leaves isPending stuck
   * and React says so in the console - so it gets a transition of its
   * own rather than the one a form's action prop would have given it.
   */
  const [reordering, startReorder] = useTransition();

  /* The server's order is the truth; a fresh load replaces ours. */
  useEffect(() => {
    setOrder(bonuses.map((b) => b.id));
  }, [bonuses]);

  const rows = useMemo(() => {
    const byId = new Map(bonuses.map((b) => [b.id, b]));
    return order
      .map((id) => byId.get(id))
      .filter((b): b is BonusTabRow => b !== undefined);
  }, [order, bonuses]);

  function commit(next: string[]): void {
    setOrder(next);

    const data = new FormData();
    data.set('slug', slug);
    data.set('order', next.join(','));

    startReorder(() => {
      reorder(data);
    });
  }

  const worths = rows.map((r) => r.worthCents);
  const unpriced = worths.filter((w) => w === null).length;
  const total = worths.reduce((sum: number, w) => sum + (w ?? 0), 0);
  const editing = rows.find((r) => r.id === editingId) ?? null;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0">
      <div className="flex min-w-0 flex-col gap-5">
        <section className="border-border-default bg-bg-raised rounded-2xl border p-5 shadow-sm">
          <div className="mb-1 flex items-start justify-between gap-3">
            <h2 className="text-fg text-base font-semibold">Free bonuses</h2>
            <span className="flex items-center gap-2">
              <span className="text-fg-muted text-sm">
                {settings.enabled ? 'On' : 'Off'}
              </span>
              <Switch
                slug={slug}
                name="enabled"
                on={settings.enabled}
                label="Show bonuses on the store"
              />
            </span>
          </div>
          <p className="text-fg-muted mb-4 text-sm">
            Optional. Extra ebooks the buyer gets free when they buy this
            workbook. Switch it off and nothing about bonuses shows on the
            store.
          </p>

          <div className="space-y-3">
            <SettingRow
              title="Who gets them"
              hint="Members read online, so keeping bonuses for buyers gives people a reason to buy."
            >
              <AudiencePicker slug={slug} audience={settings.audience} />
            </SettingRow>

            <SettingRow
              title="Show “worth” prices and the total"
              hint="Shows the value of each bonus and the total on the product page."
            >
              <Switch
                slug={slug}
                name="showWorth"
                on={settings.showWorth}
                label="Show worth prices"
              />
            </SettingRow>

            <SettingRow
              title="Offer ends"
              hint="Leave open, or pick a date. The store shows the real end date — never a fake timer."
            >
              <EndDate slug={slug} endsAt={settings.endsAt} />
            </SettingRow>

            <SettingRow
              title="Take bonuses back after a refund"
              hint="If an order is refunded, its bonus ebooks leave the buyer’s library too."
            >
              <Switch
                slug={slug}
                name="revokeOnRefund"
                on={settings.revokeOnRefund}
                label="Take bonuses back after a refund"
              />
            </SettingRow>
          </div>

          <div className="border-border-default mt-5 rounded-xl border">
            <div className="border-border-default text-fg-muted flex items-center justify-between border-b px-4 py-2 text-xs">
              <span className="font-semibold tracking-wide uppercase">
                Bonus ebooks · {rows.length}
              </span>
              <span className="flex items-center gap-6">
                <span>Worth</span>
                <span>
                  {reordering
                    ? 'Saving the order…'
                    : 'Drag to change the order'}
                </span>
              </span>
            </div>

            {rows.length === 0 ? (
              <p className="text-fg-muted px-4 py-6 text-sm">
                No bonuses yet. Add one below.
              </p>
            ) : (
              <ul className="divide-border-default divide-y">
                {rows.map((row, index) => (
                  <BonusRow
                    key={row.id}
                    slug={slug}
                    row={row}
                    position={index + 1}
                    currency={currency}
                    editing={row.id === editingId}
                    onEdit={() =>
                      setEditingId(row.id === editingId ? null : row.id)
                    }
                    onMove={(by) => commit(moved(order, row.id, by))}
                    onDragStart={() => {
                      dragged.current = row.id;
                    }}
                    onDropOn={() => {
                      const from = dragged.current;
                      dragged.current = null;
                      if (from) commit(dropped(order, from, row.id));
                    }}
                  />
                ))}
              </ul>
            )}
          </div>

          {editing?.kind === 'ebook' && (
            <div className="mt-4">
              <EbookEditor
                slug={slug}
                row={editing}
                position={rows.indexOf(editing) + 1}
                onClose={() => setEditingId(null)}
              />
            </div>
          )}

          {editing?.kind === 'store_workbook' && (
            <p className="border-border-default bg-bg-sunken text-fg-muted mt-4 rounded-xl border p-4 text-sm">
              <strong className="text-fg">{editing.title}</strong> is a store
              workbook. Its cover, files and price come from the workbook itself
              — edit it there.
            </p>
          )}

          <div className="border-warm-subtle bg-warm-subtle/40 mt-5 rounded-xl border p-4">
            <h3 className="text-fg mb-3 text-sm font-semibold">
              + Add a bonus ebook
            </h3>

            <div className="grid gap-3 sm:grid-cols-2">
              <AddCard
                title="Upload a new ebook"
                hint="PDF up to 200 MB. Add a cover, title, one line and its worth."
                open={adding === 'upload'}
                onOpen={() => setAdding(adding === 'upload' ? null : 'upload')}
              />
              <AddCard
                title="Reuse one you’ve added before"
                hint="Pick from your bonus library. Edit it once, it updates everywhere."
                badge={`${library.length} saved`}
                open={adding === 'library'}
                onOpen={() =>
                  setAdding(adding === 'library' ? null : 'library')
                }
              />
            </div>

            <div className="mt-3">
              <AddCard
                title="Give a store workbook free"
                hint="Its cover, files and store price are used automatically."
                open={adding === 'store'}
                onOpen={() => setAdding(adding === 'store' ? null : 'store')}
              />
            </div>

            {adding === 'upload' && <UploadEbook slug={slug} />}
            {adding === 'library' && (
              <PickFromLibrary
                slug={slug}
                library={library}
                already={
                  new Set(
                    bonuses
                      .map((b) => b.ebookId)
                      .filter((id): id is string => id !== null),
                  )
                }
                currency={currency}
              />
            )}
            {adding === 'store' && (
              <PickStoreWorkbook slug={slug} giveable={giveable} />
            )}
          </div>
        </section>
      </div>

      <aside className="flex flex-col gap-5">
        <section className="bg-navy-900 rounded-2xl p-5">
          <h2 className="text-on-navy-subtle mb-3 text-xs font-semibold tracking-wide uppercase">
            What buyers see
          </h2>

          {/*
            A total of $0.00 is a claim, and the wrong one: it reads as
            "these bonuses are worth nothing" rather than "there are no
            bonuses". Same for a total nobody can compute because a
            bonus has no worth price yet.
          */}
          <p className="text-on-navy text-3xl font-semibold">
            {rows.length === 0 || unpriced > 0
              ? '—'
              : formatCents(total, currency)}
            <span className="text-on-navy-muted ml-2 text-sm font-normal">
              of free ebooks
            </span>
          </p>

          {rows.length === 0 && (
            <p className="text-on-navy-muted mt-1 text-sm">
              No bonuses on this workbook yet.
            </p>
          )}

          {rows.length > 0 && workbookPriceCents !== null && unpriced === 0 && (
            <p className="text-on-navy-muted mt-1 text-sm">
              with a {formatCents(workbookPriceCents, currency)} workbook ·
              total value {formatCents(total + workbookPriceCents, currency)}
            </p>
          )}

          <ul className="mt-4 space-y-2">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="text-on-navy flex min-w-0 items-center gap-2">
                  <span className="size-3 shrink-0 rounded-sm bg-current opacity-80" />
                  <span className="truncate">{row.title}</span>
                </span>
                <span className="text-on-navy-muted shrink-0 tabular-nums">
                  {row.worthCents === null
                    ? '—'
                    : formatCents(row.worthCents, currency)}
                </span>
              </li>
            ))}
          </ul>

          {unpriced > 0 && (
            <p className="bg-navy-800 text-on-navy-muted mt-4 rounded-lg p-3 text-xs">
              {unpriced === 1 ? 'One bonus has' : `${unpriced} bonuses have`} no
              worth price. The total won’t show on the store until{' '}
              {unpriced === 1 ? 'it has' : 'they have'} one.
            </p>
          )}

          <a
            href={`/products/${slug}`}
            target="_blank"
            rel="noreferrer"
            className="text-navy-900 mt-4 block rounded-lg bg-white px-4 py-2 text-center text-sm font-medium"
          >
            See it on the store ↗
          </a>
        </section>

        <GuidanceCard title="Keep “worth” prices honest">
          <p className="text-fg-muted mb-3 text-sm">
            Only use a price the ebook really sells for. Made-up “worth” prices
            can break consumer-protection rules and lose buyers’ trust.
          </p>
          <Ticks
            items={[
              'Store workbooks use their real store price — it can’t be changed here.',
              'If you change a workbook’s price, the bonus worth updates too.',
            ]}
          />
        </GuidanceCard>

        <GuidanceCard title="How buyers get them">
          <Ticks
            items={[
              'They arrive as separate PDFs in the buyer’s library, under this workbook, labelled “Free bonus”.',
              'Each page is stamped with the buyer’s name, like the workbook.',
              'Same download limit as the workbook.',
              'Change a bonus later and everyone who has it gets the new version.',
            ]}
          />
        </GuidanceCard>
      </aside>
    </div>
  );
}

function SettingRow({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border-default flex items-center justify-between gap-4 rounded-xl border px-4 py-3">
      <div className="min-w-0">
        <p className="text-fg text-sm font-medium">{title}</p>
        <p className="text-fg-muted mt-0.5 text-xs">{hint}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function AudiencePicker({
  slug,
  audience,
}: {
  slug: string;
  audience: 'buyers_only' | 'buyers_and_members';
}) {
  const [, save, saving] = useActionState(saveBonusSettingsAction, {});

  return (
    <form
      action={save}
      className="border-border-default flex rounded-lg border p-0.5"
    >
      <input type="hidden" name="slug" value={slug} />
      {(
        [
          ['buyers_only', 'Buyers only'],
          ['buyers_and_members', 'Buyers and members'],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="submit"
          name="audience"
          value={value}
          disabled={saving}
          aria-pressed={audience === value}
          className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
            audience === value
              ? 'bg-bg-sunken text-fg'
              : 'text-fg-muted hover:text-fg'
          }`}
        >
          {label}
        </button>
      ))}
    </form>
  );
}

function EndDate({ slug, endsAt }: { slug: string; endsAt: string | null }) {
  const [, save, saving] = useActionState(saveBonusSettingsAction, {});

  return (
    <form action={save} className="flex items-center gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="endsAtSubmitted" value="1" />
      <input
        type="date"
        name="endsAt"
        defaultValue={endsAt ?? ''}
        disabled={saving}
        aria-label="Offer ends"
        className="border-border-default bg-bg text-fg rounded-lg border px-3 py-1.5 text-xs"
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
      />
      {endsAt === null && (
        <span className="text-fg-muted text-xs">No end date</span>
      )}
    </form>
  );
}

function AddCard({
  title,
  hint,
  badge,
  open,
  onOpen,
}: {
  title: string;
  hint: string;
  badge?: string;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={open}
      className={`border-border-default bg-bg-raised hover:border-accent block w-full rounded-xl border p-4 text-left ${
        open ? 'border-accent' : ''
      }`}
    >
      <p className="text-fg text-sm font-medium">{title}</p>
      <p className="text-fg-muted mt-1 text-xs">{hint}</p>
      {badge && (
        <span className="bg-accent-subtle text-accent mt-2 inline-block rounded px-1.5 py-0.5 text-xs font-medium">
          {badge}
        </span>
      )}
    </button>
  );
}

/** The upload, by XMLHttpRequest, because only it reports progress. */
function UploadEbook({ slug }: { slug: string }) {
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="border-border-default bg-bg-raised mt-3 space-y-3 rounded-xl border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);

        const data = new FormData(event.currentTarget);
        const request = new XMLHttpRequest();

        request.upload.addEventListener('progress', (progress) => {
          if (progress.lengthComputable) {
            setPercent(Math.round((progress.loaded / progress.total) * 100));
          }
        });

        request.addEventListener('load', () => {
          setPercent(null);

          if (request.status >= 200 && request.status < 300) {
            window.location.reload();
            return;
          }

          try {
            setError(
              JSON.parse(request.responseText).error ?? 'Upload failed.',
            );
          } catch {
            setError('Upload failed.');
          }
        });

        request.addEventListener('error', () => {
          setPercent(null);
          setError('Upload failed.');
        });

        request.open('POST', `/api/admin/products/${slug}/bonuses`);
        request.send(data);
      }}
    >
      <label className="block">
        <span className="text-fg mb-1 block text-sm font-medium">Title</span>
        <input
          name="title"
          required
          maxLength={80}
          className="border-border-default bg-bg text-fg w-full rounded-lg border px-3 py-2 text-sm"
        />
      </label>

      <label className="block">
        <span className="text-fg mb-1 block text-sm font-medium">
          One line — what it helps with
        </span>
        <input
          name="oneLiner"
          maxLength={90}
          placeholder="e.g. Turn your projects into case studies employers read"
          className="border-border-default bg-bg text-fg w-full rounded-lg border px-3 py-2 text-sm"
        />
      </label>

      <label className="block">
        <span className="text-fg mb-1 block text-sm font-medium">Worth</span>
        <input
          name="worth"
          inputMode="decimal"
          placeholder="19"
          className="border-border-default bg-bg text-fg w-28 rounded-lg border px-3 py-2 text-sm"
        />
        <span className="text-fg-muted mt-1 block text-xs">
          The price it really sells for on its own. Leave it empty to add one
          later.
        </span>
      </label>

      <label className="block">
        <span className="text-fg mb-1 block text-sm font-medium">PDF</span>
        <input
          type="file"
          name="file"
          accept="application/pdf"
          required
          className="text-fg-muted w-full text-sm"
        />
      </label>

      {percent !== null && (
        <div className="bg-bg-sunken h-2 w-full overflow-hidden rounded-full">
          <div
            className="bg-accent h-full transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}

      {error && <p className="text-danger text-sm">{error}</p>}

      <button
        type="submit"
        disabled={percent !== null}
        className="bg-accent text-fg-on-accent rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        {percent === null ? 'Upload ebook' : `Uploading… ${percent}%`}
      </button>
    </form>
  );
}

function PickFromLibrary({
  slug,
  library,
  already,
  currency,
}: {
  slug: string;
  library: LibraryOption[];
  already: Set<string>;
  currency: string;
}) {
  const [state, add, adding] = useActionState(addBonusEbookAction, {});
  const free = library.filter((e) => !already.has(e.id));

  if (free.length === 0) {
    return (
      <p className="border-border-default bg-bg-raised text-fg-muted mt-3 rounded-xl border p-4 text-sm">
        {library.length === 0
          ? 'Nothing in the bonus library yet. Upload one and it lands here.'
          : 'Every ebook in your library is already a bonus on this workbook.'}
      </p>
    );
  }

  return (
    <form
      action={add}
      className="border-border-default bg-bg-raised mt-3 space-y-3 rounded-xl border p-4"
    >
      <input type="hidden" name="slug" value={slug} />
      <label className="block">
        <span className="text-fg mb-1 block text-sm font-medium">
          From your bonus library
        </span>
        <select
          name="ebookId"
          className="border-border-default bg-bg text-fg w-full rounded-lg border px-3 py-2 text-sm"
        >
          {free.map((ebook) => (
            <option key={ebook.id} value={ebook.id}>
              {ebook.title}
              {ebook.worthCents === null
                ? ' — no worth price'
                : ` — ${formatCents(ebook.worthCents, currency)}`}
              {ebook.usedOnProducts > 0
                ? ` · on ${ebook.usedOnProducts} workbook${ebook.usedOnProducts === 1 ? '' : 's'}`
                : ''}
            </option>
          ))}
        </select>
      </label>

      {state.error && <p className="text-danger text-sm">{state.error}</p>}

      <button
        type="submit"
        disabled={adding}
        className="bg-accent text-fg-on-accent rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        Add this bonus
      </button>
    </form>
  );
}

function PickStoreWorkbook({
  slug,
  giveable,
}: {
  slug: string;
  giveable: GiveableOption[];
}) {
  const [state, add, adding] = useActionState(addBonusWorkbookAction, {});

  if (giveable.length === 0) {
    return (
      <p className="border-border-default bg-bg-raised text-fg-muted mt-3 rounded-xl border p-4 text-sm">
        No other published workbooks to give away.
      </p>
    );
  }

  return (
    <form
      action={add}
      className="border-border-default bg-bg-raised mt-3 space-y-3 rounded-xl border p-4"
    >
      <input type="hidden" name="slug" value={slug} />
      <label className="block">
        <span className="text-fg mb-1 block text-sm font-medium">
          Which workbook
        </span>
        <select
          name="bonusProductId"
          className="border-border-default bg-bg text-fg w-full rounded-lg border px-3 py-2 text-sm"
        >
          {giveable.map((option) => (
            <option key={option.id} value={option.id}>
              {option.title}
            </option>
          ))}
        </select>
      </label>

      <p className="text-fg-muted text-xs">
        Its cover, files and store price are used automatically.
      </p>

      {state.error && <p className="text-danger text-sm">{state.error}</p>}

      <button
        type="submit"
        disabled={adding}
        className="bg-accent text-fg-on-accent rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
      >
        Give it away free
      </button>
    </form>
  );
}

function GuidanceCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-border-default bg-bg-raised rounded-2xl border p-5">
      <h3 className="text-fg mb-2 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Ticks({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item} className="text-fg-muted flex gap-2 text-xs">
          <span className="text-success shrink-0">✓</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
