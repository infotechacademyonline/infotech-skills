'use client';

/**
 * product-story-editor.tsx
 * The product story, edited as an ordered list of blocks.
 * Called by: app/(admin)/admin/products/[slug]/page.tsx
 *
 * What replaced what
 * ------------------
 * This was a single Markdown textarea. It could produce any page shape at
 * all, which sounds like freedom and in practice meant no two workbooks
 * had their reviews in the same place, and nothing could tell a writer
 * their page had no promise on it. Named blocks move the shape into the
 * shop and leave the words to the writer, and they are what lets the
 * badge next to each row say "Empty" before a buyer finds out.
 *
 * The whole story is one piece of state here, and it is posted as one
 * JSON field. Blocks are not saved individually: a story is read whole by
 * the page that shows it, so saving it in pieces would buy nothing and
 * cost a half-written page every time somebody closed the tab mid-edit.
 *
 * The Markdown is not deleted. A workbook that has never been opened in
 * this editor still has its old description, and the store still renders
 * it - see features/catalog/story.ts for why both columns stay.
 */

import {
  ArrowRight,
  Check,
  ChevronDown,
  Columns2,
  Eye,
  GripVertical,
  Info,
  List,
  Lock,
  type LucideIcon,
  Plus,
  Quote,
  Sparkles,
  Type,
  User,
  Users,
} from 'lucide-react';
import { useActionState, useId, useMemo, useState } from 'react';
import {
  AUTOMATIC_BLOCKS,
  BLOCK_LABELS,
  type BlockStatus,
  blockStatus,
  defaultStory,
  EXTRA_KINDS,
  type ExtraKind,
  emptyBlock,
  STATUS_LABELS,
  type StoryBlock,
  type StoryBlockKind,
  storyProgress,
} from '@/features/catalog/story';
import { type AdminFormState, saveProductStoryAction } from '../actions';
import { StoryBlockFields } from './story-block-fields';

const EMPTY: AdminFormState = {};

const ICONS: Record<StoryBlockKind, LucideIcon> = {
  big_promise: Sparkles,
  sound_familiar: Info,
  outcomes: Check,
  who_for: Users,
  how_it_works: List,
  author_note: User,
  final_push: ArrowRight,
  text: Type,
  list: List,
  quote: Quote,
  before_after: Columns2,
};

const STATUS_CLASS: Record<BlockStatus, string> = {
  done: 'bg-success/10 text-success',
  'needs-work': 'bg-warning/10 text-warning',
  empty: 'bg-bg-sunken text-fg-subtle',
  hidden: 'bg-bg-sunken text-fg-subtle',
};

/** Blocks a writer can add more than one of, with the labels on the buttons. */
const ADDABLE: { kind: ExtraKind; label: string }[] = EXTRA_KINDS.map(
  (kind) => ({ kind, label: BLOCK_LABELS[kind].title }),
);

export interface StorySource {
  slug: string;
  title: string;
  blocks: StoryBlock[];
}

export function ProductStoryEditor({
  id,
  slug,
  blocks: saved,
  legacyMarkdown,
  sources,
}: {
  id: string;
  slug: string;
  /** Null when this workbook has never been opened in the block editor. */
  blocks: StoryBlock[] | null;
  /** The old Markdown, shown as a reference while a story is rewritten. */
  legacyMarkdown: string;
  /** Other workbooks that already have a story, to copy a shape from. */
  sources: StorySource[];
}) {
  const [state, action, pending] = useActionState(
    saveProductStoryAction,
    EMPTY,
  );

  const initial = useMemo(() => saved ?? defaultStory(), [saved]);
  const [blocks, setBlocks] = useState<StoryBlock[]>(initial);
  const [openId, setOpenId] = useState<string | null>(
    initial.at(0)?.id ?? null,
  );
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [copyFrom, setCopyFrom] = useState('');
  const listId = useId();

  const serialised = JSON.stringify(blocks);
  const dirty = serialised !== JSON.stringify(initial);
  const progress = storyProgress(blocks);

  /* ---------------- mutations ---------------- */

  const patch = (blockId: string, next: Partial<StoryBlock>) =>
    setBlocks((current) =>
      current.map((block) =>
        block.id === blockId ? ({ ...block, ...next } as StoryBlock) : block,
      ),
    );

  const move = (from: number, to: number) =>
    setBlocks((current) => {
      if (to < 0 || to >= current.length) return current;
      const next = [...current];
      const [lifted] = next.splice(from, 1);
      if (lifted) next.splice(to, 0, lifted);
      return next;
    });

  const addBlock = (kind: ExtraKind) => {
    const block = emptyBlock(kind, crypto.randomUUID());
    setBlocks((current) => [...current, block]);
    setOpenId(block.id);
  };

  const removeBlock = (blockId: string) =>
    setBlocks((current) => current.filter((block) => block.id !== blockId));

  /*
   * Copying another workbook's story takes its shape and its words, and
   * gives every block a new id - ids are only ever local to one story,
   * and two blocks sharing one would make React reuse the wrong row.
   */
  const copyStory = () => {
    const source = sources.find((item) => item.slug === copyFrom);
    if (!source) return;
    setBlocks(
      source.blocks.map((block) => ({ ...block, id: crypto.randomUUID() })),
    );
    setOpenId(null);
  };

  /* ---------------- the running order ---------------- */

  /**
   * The list as the writer sees it: their blocks, with the shop's own
   * blocks slotted in where they will actually appear. Showing only the
   * editable ones would have somebody place their closing line fourth
   * from the end and find it last on the page.
   */
  const rows = useMemo(() => {
    const out: (
      | { type: 'block'; block: StoryBlock; index: number }
      | { type: 'auto'; key: string; title: string; note: string }
    )[] = [];
    blocks.forEach((block, index) => {
      out.push({ type: 'block', block, index });
      for (const auto of AUTOMATIC_BLOCKS) {
        if (auto.after === block.kind)
          out.push({
            type: 'auto',
            key: auto.key,
            title: auto.title,
            note: auto.note,
          });
      }
    });
    return out;
  }, [blocks]);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(17rem,.75fr)]">
      <form
        action={action}
        className="border-border-default bg-bg-raised min-w-0 rounded-[1.75rem] border p-5 shadow-sm sm:p-7"
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="blocks" value={serialised} />

        {/* ---- header ---- */}
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-fg text-xl font-semibold tracking-tight">
              Product story
            </h2>
            <p className="text-fg-muted mt-1 max-w-2xl text-sm">
              The page a buyer reads below the buy box. Fill in the blocks that
              earn their place and switch off the rest.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-fg-muted bg-bg-sunken rounded-full px-3 py-1 text-xs font-semibold">
              {progress.done} of {progress.total} done
            </span>
            <a
              href={`/products/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="text-fg hover:border-accent border-border-default bg-bg-raised inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition"
            >
              <Eye className="size-3.5" /> Preview on store
            </a>
          </div>
        </div>

        {/* ---- list heading ---- */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-fg-subtle text-xs font-bold tracking-[.16em] uppercase">
            Blocks · in the order buyers see them
          </p>
          <p className="text-fg-subtle text-xs">Drag to reorder</p>
        </div>

        {/* ---- the blocks ---- */}
        <ul className="space-y-2.5">
          {rows.map((row) =>
            row.type === 'auto' ? (
              <li
                key={row.key}
                className="border-border-default bg-bg-sunken/60 flex items-center gap-3 rounded-2xl border border-dashed px-4 py-3"
              >
                <Lock className="text-fg-subtle size-4 shrink-0" />
                <div className="min-w-0">
                  <p className="text-fg-muted truncate text-sm font-medium">
                    {row.title}
                  </p>
                  <p className="text-fg-subtle truncate text-xs">{row.note}</p>
                </div>
                <span className="text-fg-subtle ml-auto shrink-0 text-xs font-semibold">
                  {row.key === 'free_bonuses' ? (
                    <a
                      href={`/admin/products/${slug}?tab=bonuses`}
                      className="text-accent hover:underline"
                    >
                      Edit →
                    </a>
                  ) : (
                    'Automatic'
                  )}
                </span>
              </li>
            ) : (
              <BlockRow
                key={row.block.id}
                block={row.block}
                index={row.index}
                total={blocks.length}
                listId={listId}
                open={openId === row.block.id}
                dragging={dragFrom === row.index}
                removable={(EXTRA_KINDS as readonly string[]).includes(
                  row.block.kind,
                )}
                onToggleOpen={() =>
                  setOpenId(openId === row.block.id ? null : row.block.id)
                }
                onPatch={(next) => patch(row.block.id, next)}
                onMove={(to) => move(row.index, to)}
                onRemove={() => removeBlock(row.block.id)}
                onDragStart={() => setDragFrom(row.index)}
                onDragEnd={() => setDragFrom(null)}
                onDropOn={() => {
                  if (dragFrom !== null) move(dragFrom, row.index);
                  setDragFrom(null);
                }}
              />
            ),
          )}
        </ul>

        {/* ---- add a block ---- */}
        <div className="border-border-default mt-5 flex flex-wrap items-center gap-2 border-t pt-5">
          <span className="text-fg-muted text-sm font-medium">
            Add a block:
          </span>
          {ADDABLE.map((item) => (
            <button
              key={item.kind}
              type="button"
              onClick={() => addBlock(item.kind)}
              className="text-fg-muted hover:border-accent hover:text-fg border-border-default bg-bg-raised inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition"
            >
              <Plus className="size-3.5" />
              {item.label}
            </button>
          ))}
          <span className="text-fg-subtle border-border-default rounded-xl border border-dashed px-3 py-1.5 text-xs">
            Image · Video — soon
          </span>
        </div>

        <p className="text-fg-subtle mt-4 text-xs leading-5">
          Blocks you switch off stay saved but don’t show on the store. Changes
          go live when you press Save.
        </p>

        {/* ---- save ---- */}
        <div className="border-border-default mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
          <div aria-live="polite" className="text-sm">
            {state.error && (
              <span role="alert" className="text-danger">
                {state.error}
              </span>
            )}
            {state.done && !dirty && (
              <span role="status" className="text-success">
                {state.done}
              </span>
            )}
            {dirty && !state.error && (
              <span className="text-fg-muted">Unsaved changes</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {dirty && (
              <button
                type="button"
                onClick={() => {
                  setBlocks(initial);
                  setOpenId(null);
                }}
                className="text-fg-muted hover:text-fg border-border-default rounded-xl border px-4 py-2.5 text-sm font-semibold transition"
              >
                Discard
              </button>
            )}
            <button
              type="submit"
              disabled={pending}
              className="text-fg-on-accent bg-accent rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-60"
            >
              {pending ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>

      <StoryAside
        blocks={blocks}
        sources={sources}
        copyFrom={copyFrom}
        onCopyFrom={setCopyFrom}
        onCopy={copyStory}
        legacyMarkdown={legacyMarkdown}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * One row
 * ------------------------------------------------------------------ */

function BlockRow({
  block,
  index,
  total,
  listId,
  open,
  dragging,
  removable,
  onToggleOpen,
  onPatch,
  onMove,
  onRemove,
  onDragStart,
  onDragEnd,
  onDropOn,
}: {
  block: StoryBlock;
  index: number;
  total: number;
  listId: string;
  open: boolean;
  dragging: boolean;
  removable: boolean;
  onToggleOpen: () => void;
  onPatch: (patch: Partial<StoryBlock>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDropOn: () => void;
}) {
  const label = BLOCK_LABELS[block.kind];
  const Icon = ICONS[block.kind];
  const status = blockStatus(block);
  const panelId = `${listId}-${block.id}`;

  return (
    <li
      /* Dropping is handled on the row rather than a gap between rows:
         fewer targets, and a row is a thing somebody can actually hit. */
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDropOn}
      className={`bg-bg-raised rounded-2xl border transition ${
        dragging ? 'border-accent opacity-60' : 'border-border-default'
      }`}
    >
      <div className="flex items-center gap-3 px-3 py-3 sm:px-4">
        {/*
         * The handle drags with a mouse and moves with the arrow keys.
         * Drag alone would make reordering impossible without one, and
         * the order of these blocks is the order of the page.
         */}
        <button
          type="button"
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              onMove(index - 1);
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              onMove(index + 1);
            }
          }}
          aria-label={`Reorder ${label.title}. Position ${index + 1} of ${total}. Use the arrow keys to move it.`}
          className="text-fg-subtle hover:text-fg cursor-grab rounded-lg p-1 transition active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>

        <Icon
          className={`size-4 shrink-0 ${block.on ? 'text-accent' : 'text-fg-subtle'}`}
        />

        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-controls={panelId}
          className="min-w-0 flex-1 text-left"
        >
          <p className="text-fg truncate text-sm font-semibold">
            {label.title}
          </p>
          <p className="text-fg-subtle truncate text-xs">{label.note}</p>
        </button>

        <span
          className={`hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold sm:inline ${STATUS_CLASS[status]}`}
        >
          {STATUS_LABELS[status]}
        </span>

        {/* Switch. A plain checkbox underneath, so it is reachable and
            announced as a checkbox rather than mimed with a div. */}
        <label className="relative inline-flex shrink-0 cursor-pointer items-center">
          <input
            type="checkbox"
            checked={block.on}
            onChange={(event) => onPatch({ on: event.target.checked })}
            className="peer sr-only"
          />
          <span className="sr-only">Show {label.title} on the store</span>
          <span className="peer-focus-visible:ring-accent/40 bg-border-strong peer-checked:bg-accent h-5 w-9 rounded-full transition peer-focus-visible:ring-2" />
          <span className="bg-bg pointer-events-none absolute left-0.5 size-4 rounded-full transition peer-checked:translate-x-4" />
        </label>

        <button
          type="button"
          onClick={onToggleOpen}
          aria-hidden
          tabIndex={-1}
          className="text-fg-subtle hover:text-fg shrink-0 rounded-lg p-1 transition"
        >
          <ChevronDown
            className={`size-4 transition ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {open && (
        <div
          id={panelId}
          className="border-border-default border-t px-4 py-5 sm:px-5"
        >
          <StoryBlockFields block={block} onPatch={onPatch} />
          {removable && (
            <button
              type="button"
              onClick={onRemove}
              className="text-danger mt-5 text-xs font-semibold hover:underline"
            >
              Remove this block
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ *
 * The rail
 * ------------------------------------------------------------------ */

const TIPS = [
  'Lead with the result a buyer wants.',
  'Turn workbook features into practical outcomes.',
  'Say who it is for and what skills it assumes.',
  'Say who it is not for. It wins more than it loses.',
  'Only promise what the workbook delivers.',
];

function StoryAside({
  blocks,
  sources,
  copyFrom,
  onCopyFrom,
  onCopy,
  legacyMarkdown,
}: {
  blocks: StoryBlock[];
  sources: StorySource[];
  copyFrom: string;
  onCopyFrom: (slug: string) => void;
  onCopy: () => void;
  legacyMarkdown: string;
}) {
  const copyId = useId();

  /*
   * The map shows what a buyer will actually meet, so a switched-off
   * block is absent from it rather than greyed out in it. A writer
   * looking here is asking "what does the page look like now?", and the
   * honest answer leaves out the parts that are off.
   */
  const map = useMemo(() => {
    const out: {
      key: string;
      label: string;
      tone: 'story' | 'auto' | 'bonus';
    }[] = [
      { key: 'buybox', label: 'Buy box + short description', tone: 'auto' },
    ];
    for (const block of blocks) {
      if (block.on)
        out.push({
          key: block.id,
          label: BLOCK_LABELS[block.kind].title,
          tone: 'story',
        });
      for (const auto of AUTOMATIC_BLOCKS) {
        if (auto.after === block.kind)
          out.push({
            key: auto.key,
            label: auto.title,
            tone: auto.key === 'free_bonuses' ? 'bonus' : 'auto',
          });
      }
    }
    return out;
  }, [blocks]);

  const tone = {
    story: 'bg-blue-400/20 text-sky-200 ring-1 ring-sky-300/30',
    bonus: 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-300/30',
    auto: 'bg-white/5 text-slate-300',
  };

  return (
    <aside className="flex min-w-0 flex-col gap-5">
      <section className="bg-navy-900 rounded-[1.75rem] p-5 text-white shadow-sm sm:p-6">
        <p className="text-xs font-bold tracking-[.16em] text-sky-300 uppercase">
          Where it shows on the page
        </p>
        <div className="mt-5 space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
          {map.map((item) => (
            <div
              key={item.key}
              className={`rounded-lg px-3 py-2 ${tone[item.tone]}`}
            >
              {item.label}
            </div>
          ))}
        </div>
        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-300">
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-sky-300" /> Your story
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-amber-300" /> Bonuses
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-slate-400" /> Automatic
          </li>
        </ul>
      </section>

      <section className="border-border-default bg-bg-raised rounded-[1.75rem] border p-5 shadow-sm sm:p-6">
        <h3 className="text-fg text-lg font-semibold">Writing tips</h3>
        <ol className="text-fg-muted mt-4 space-y-3 text-sm leading-6">
          {TIPS.map((tip, index) => (
            <li key={tip}>
              <span className="text-accent mr-2 font-bold">
                {String(index + 1).padStart(2, '0')}
              </span>
              {tip}
            </li>
          ))}
        </ol>
      </section>

      {sources.length > 0 && (
        <section className="border-border-default bg-bg-raised rounded-[1.75rem] border p-5 shadow-sm sm:p-6">
          <h3 className="text-fg text-lg font-semibold">
            Start from another workbook
          </h3>
          <p className="text-fg-muted mt-1.5 text-sm">
            Copies its blocks and words into this one. Nothing is saved until
            you press Save.
          </p>
          <label htmlFor={copyId} className="sr-only">
            Workbook to copy the story from
          </label>
          <div className="mt-3 flex gap-2">
            <select
              id={copyId}
              value={copyFrom}
              onChange={(event) => onCopyFrom(event.target.value)}
              className="text-fg border-border-default bg-bg-sunken focus:border-accent min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm outline-none"
            >
              <option value="">Choose a workbook…</option>
              {sources.map((source) => (
                <option key={source.slug} value={source.slug}>
                  {source.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onCopy}
              disabled={!copyFrom}
              className="text-fg hover:border-accent border-border-default rounded-xl border px-4 py-2 text-sm font-semibold transition disabled:opacity-50"
            >
              Copy
            </button>
          </div>
        </section>
      )}

      {/*
       * Kept visible while a workbook is moved across from the old
       * Markdown. Without it the words a writer is transcribing are one
       * page back, which is how half a description gets lost.
       */}
      {legacyMarkdown.trim() !== '' && (
        <details className="border-border-default bg-bg-raised rounded-[1.75rem] border p-5 shadow-sm sm:p-6">
          <summary className="text-fg cursor-pointer text-sm font-semibold">
            Previous description
          </summary>
          <p className="text-fg-subtle mt-2 text-xs">
            The old Markdown story. It still shows on the store until this
            workbook has blocks of its own.
          </p>
          <pre className="text-fg-muted bg-bg-sunken mt-3 max-h-64 overflow-auto rounded-xl p-3 text-xs leading-5 whitespace-pre-wrap">
            {legacyMarkdown}
          </pre>
        </details>
      )}
    </aside>
  );
}
