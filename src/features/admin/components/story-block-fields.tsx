'use client';

/**
 * story-block-fields.tsx
 * The inside of an open story block: the actual inputs, one set per kind.
 * Called by: product-story-editor.tsx
 *
 * Split out from the editor because the editor's job is the list - order,
 * on and off, what is finished - and this file's job is one block's
 * fields. Together they were four hundred lines where the only thing a
 * reader usually wants is one or the other.
 *
 * Every field is controlled and reports upward. Nothing here keeps state
 * of its own: the whole story lives in one place in the editor, which is
 * what makes "are there unsaved changes?" a comparison rather than a
 * flag somebody has to remember to set.
 */

import { Plus, X } from 'lucide-react';
import type { StoryBlock } from '@/features/catalog/story';

/*
 * Lengths are advisory - the counter turns amber near the limit and the
 * input stops at it. They are here because a headline that runs to three
 * lines breaks the page layout, and finding that out on the store is
 * worse than being stopped while writing.
 */
const LIMIT = {
  label: 60,
  headline: 80,
  sub: 160,
  body: 800,
  short: 200,
  cta: 40,
  line: 120,
  heading: 80,
  attribution: 80,
} as const;

const inputClass =
  'w-full rounded-xl border border-border-default bg-bg-sunken px-3 py-2.5 text-sm text-fg outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

function Counter({ value, max }: { value: string; max: number }) {
  const near = value.length > max * 0.9;
  return (
    <span
      className={`text-xs tabular-nums ${near ? 'text-warning' : 'text-fg-subtle'}`}
    >
      {value.length}/{max}
    </span>
  );
}

function Field({
  label,
  hint,
  optional,
  value,
  max,
  rows,
  placeholder,
  onChange,
}: {
  label: string;
  hint?: string;
  optional?: boolean;
  value: string;
  max: number;
  rows?: number;
  placeholder?: string;
  onChange: (next: string) => void;
}) {
  const id = `f-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-fg text-sm font-medium">
          {label}
          {optional && (
            <span className="text-fg-subtle ml-1.5 font-normal">
              (Optional)
            </span>
          )}
        </label>
        <Counter value={value} max={max} />
      </div>
      {rows ? (
        <textarea
          id={id}
          rows={rows}
          maxLength={max}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} resize-y leading-6`}
        />
      ) : (
        <input
          id={id}
          type="text"
          maxLength={max}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={inputClass}
        />
      )}
      {hint && <p className="text-fg-subtle mt-1.5 text-xs">{hint}</p>}
    </div>
  );
}

/**
 * A list of one-line entries, as used by the outcomes and both halves of
 * "who it's for".
 *
 * Removing the last line leaves one empty line rather than none. An empty
 * list renders as a block with no way to start typing again, and a writer
 * who has just deleted everything is exactly the person who needs the
 * box to still be there.
 */
function LineList({
  label,
  hint,
  items,
  placeholder,
  onChange,
}: {
  label: string;
  hint?: string;
  items: string[];
  placeholder?: string;
  onChange: (next: string[]) => void;
}) {
  const set = (index: number, value: string) =>
    onChange(items.map((item, i) => (i === index ? value : item)));
  const remove = (index: number) => {
    const next = items.filter((_, i) => i !== index);
    onChange(next.length ? next : ['']);
  };

  return (
    <div>
      <p className="text-fg mb-1.5 text-sm font-medium">{label}</p>
      <ul className="space-y-2">
        {items.map((item, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: entries are not unique and reorder by position
            key={index}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={item}
              maxLength={LIMIT.line}
              placeholder={placeholder}
              aria-label={`${label}, line ${index + 1}`}
              onChange={(event) => set(index, event.target.value)}
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => remove(index)}
              aria-label={`Remove line ${index + 1}`}
              className="text-fg-subtle hover:text-danger hover:border-danger/40 border-border-default rounded-lg border p-2 transition"
            >
              <X className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => onChange([...items, ''])}
        className="text-accent mt-2.5 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-semibold hover:underline"
      >
        <Plus className="size-4" /> Add a line
      </button>
      {hint && <p className="text-fg-subtle mt-2 text-xs">{hint}</p>}
    </div>
  );
}

/** The fields for one block. `onPatch` merges into the block. */
export function StoryBlockFields({
  block,
  onPatch,
}: {
  block: StoryBlock;
  onPatch: (patch: Partial<StoryBlock>) => void;
}) {
  switch (block.kind) {
    case 'big_promise':
      return (
        <div className="space-y-4">
          <Field
            label="Small label above"
            optional
            value={block.label}
            max={LIMIT.label}
            placeholder="FOR ANYONE WHO WORKS WITH SQL"
            onChange={(label) => onPatch({ label })}
          />
          <Field
            label="Headline"
            hint="Say what they'll be able to do — not what the book contains."
            value={block.headline}
            max={LIMIT.headline}
            placeholder="Find out why your queries are slow, then fix them"
            onChange={(headline) => onPatch({ headline })}
          />
          <Field
            label="Line under it"
            value={block.sub}
            max={LIMIT.sub}
            rows={2}
            placeholder="Read a query plan, spot the slow step, and know which index to add."
            onChange={(sub) => onPatch({ sub })}
          />
        </div>
      );

    case 'sound_familiar':
      return (
        <Field
          label="The problem, in their words"
          hint="Describe the frustration they already have. If they nod, they keep reading."
          value={block.body}
          max={LIMIT.body}
          rows={5}
          placeholder="You add an index, the query is still slow, and nobody can tell you why."
          onChange={(body) => onPatch({ body })}
        />
      );

    case 'outcomes':
      return (
        <LineList
          label="One line per result"
          hint="Start each line with a verb. 3–6 lines works best."
          items={block.items}
          placeholder="Read a query plan end to end"
          onChange={(items) => onPatch({ items })}
        />
      );

    case 'who_for':
      return (
        <div className="grid gap-5 sm:grid-cols-2">
          <LineList
            label="Who it's for"
            items={block.forItems}
            placeholder="Analysts who write SQL every day"
            onChange={(forItems) => onPatch({ forItems })}
          />
          <LineList
            label="Who it's not for"
            hint="Being honest here loses you the wrong buyer and wins the right one."
            items={block.notForItems}
            placeholder="Anyone who has never written a SELECT"
            onChange={(notForItems) => onPatch({ notForItems })}
          />
        </div>
      );

    case 'how_it_works':
      return (
        <Field
          label="Why this workbook gets results"
          hint="The method, briefly. Labs, worked examples, the order things come in."
          value={block.body}
          max={LIMIT.body}
          rows={5}
          placeholder="Nine labs against a real database. Each one breaks something, then has you fix it."
          onChange={(body) => onPatch({ body })}
        />
      );

    case 'author_note':
      return (
        <Field
          label="A short personal message"
          hint="Written as yourself, to one reader. Two or three sentences."
          value={block.body}
          max={LIMIT.body}
          rows={5}
          placeholder="I wrote this after watching the same three mistakes cost teams whole afternoons."
          onChange={(body) => onPatch({ body })}
        />
      );

    case 'final_push':
      return (
        <div className="space-y-4">
          <Field
            label="Closing line"
            value={block.body}
            max={LIMIT.short}
            rows={3}
            placeholder="Spend an afternoon on this and stop guessing at slow queries."
            onChange={(body) => onPatch({ body })}
          />
          <Field
            label="Button text"
            hint="Short and plain. “Get the workbook” beats “Purchase now”."
            value={block.cta}
            max={LIMIT.cta}
            placeholder="Get the workbook"
            onChange={(cta) => onPatch({ cta })}
          />
        </div>
      );

    case 'text':
      return (
        <div className="space-y-4">
          <Field
            label="Heading"
            optional
            value={block.heading}
            max={LIMIT.heading}
            onChange={(heading) => onPatch({ heading })}
          />
          <Field
            label="Paragraph"
            value={block.body}
            max={LIMIT.body}
            rows={5}
            onChange={(body) => onPatch({ body })}
          />
        </div>
      );

    case 'list':
      return (
        <div className="space-y-4">
          <Field
            label="Heading"
            optional
            value={block.heading}
            max={LIMIT.heading}
            onChange={(heading) => onPatch({ heading })}
          />
          <LineList
            label="Points"
            items={block.items}
            onChange={(items) => onPatch({ items })}
          />
        </div>
      );

    case 'quote':
      return (
        <div className="space-y-4">
          <Field
            label="Quote"
            value={block.body}
            max={LIMIT.short}
            rows={3}
            onChange={(body) => onPatch({ body })}
          />
          <Field
            label="Who said it"
            optional
            value={block.attribution}
            max={LIMIT.attribution}
            onChange={(attribution) => onPatch({ attribution })}
          />
        </div>
      );

    case 'before_after':
      return (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Before"
            value={block.before}
            max={LIMIT.short}
            rows={4}
            placeholder="Guessing which index might help"
            onChange={(before) => onPatch({ before })}
          />
          <Field
            label="After"
            value={block.after}
            max={LIMIT.short}
            rows={4}
            placeholder="Reading the plan and knowing"
            onChange={(after) => onPatch({ after })}
          />
        </div>
      );
  }
}
