/**
 * story.ts
 * The shape of a product story: an ordered list of blocks, what counts as
 * a finished one, and what the store does with them.
 * Called by: the admin story editor, the storefront product page, and the
 * action that saves either.
 *
 * Why blocks rather than one box of Markdown
 * ------------------------------------------
 * The story used to be a single `description_md` column and a textarea.
 * That is the most flexible thing you can offer and the least useful: it
 * cannot tell you a workbook is missing its promise, it cannot put the
 * reviews in the same place on every page, and two people writing the
 * same shop end up with two different page shapes. Named blocks give the
 * page a skeleton the shop controls and leave the words to the writer.
 *
 * Stored as one jsonb column, not a table of rows. The story is always
 * read whole and always written whole - there is no screen that wants
 * block four of nine - so rows would buy ordering and diffing that
 * nothing needs, and cost a join on every product page.
 *
 * Nothing here imports React or the database. It is the vocabulary both
 * sides speak, which is what lets the editor's "is this finished?" badge
 * and the storefront's "should this show?" ask the same function instead
 * of two that drift.
 */

import { z } from 'zod';

/* ------------------------------------------------------------------ *
 * The blocks
 * ------------------------------------------------------------------ */

/**
 * Blocks a writer fills in. The order here is the order a new workbook
 * starts with, and it is the order the design lists them in.
 */
export const AUTHORED_KINDS = [
  'big_promise',
  'sound_familiar',
  'outcomes',
  'who_for',
  'how_it_works',
  'author_note',
  'final_push',
] as const;

/** Blocks somebody can add more than one of, from the "Add a block" row. */
export const EXTRA_KINDS = ['text', 'list', 'quote', 'before_after'] as const;

export type AuthoredKind = (typeof AUTHORED_KINDS)[number];
export type ExtraKind = (typeof EXTRA_KINDS)[number];
export type StoryBlockKind = AuthoredKind | ExtraKind;

const base = { id: z.string().min(1), on: z.boolean() };

/*
 * One schema per kind, discriminated on `kind`. Zod is doing real work
 * here: this column is the only part of a product that arrives as free
 * JSON, and a block with the wrong shape would not fail until a buyer
 * loaded the page. Parsed on the way in and on the way out.
 */
export const storyBlockSchema = z.discriminatedUnion('kind', [
  z.object({
    ...base,
    kind: z.literal('big_promise'),
    label: z.string(),
    headline: z.string(),
    sub: z.string(),
  }),
  z.object({ ...base, kind: z.literal('sound_familiar'), body: z.string() }),
  z.object({
    ...base,
    kind: z.literal('outcomes'),
    items: z.array(z.string()),
  }),
  z.object({
    ...base,
    kind: z.literal('who_for'),
    forItems: z.array(z.string()),
    notForItems: z.array(z.string()),
  }),
  z.object({ ...base, kind: z.literal('how_it_works'), body: z.string() }),
  z.object({ ...base, kind: z.literal('author_note'), body: z.string() }),
  z.object({
    ...base,
    kind: z.literal('final_push'),
    body: z.string(),
    cta: z.string(),
  }),
  z.object({
    ...base,
    kind: z.literal('text'),
    heading: z.string(),
    body: z.string(),
  }),
  z.object({
    ...base,
    kind: z.literal('list'),
    heading: z.string(),
    items: z.array(z.string()),
  }),
  z.object({
    ...base,
    kind: z.literal('quote'),
    body: z.string(),
    attribution: z.string(),
  }),
  z.object({
    ...base,
    kind: z.literal('before_after'),
    before: z.string(),
    after: z.string(),
  }),
]);

export type StoryBlock = z.infer<typeof storyBlockSchema>;

/**
 * The whole story.
 *
 * Capped at fifty blocks. Not because fifty is meaningful, but because
 * this is a jsonb column somebody could post a megabyte into, and a
 * product page that takes a second to serialise is a worse outcome than
 * a writer being told they have gone too far.
 */
export const storySchema = z.array(storyBlockSchema).max(50);

/* ------------------------------------------------------------------ *
 * What the shop adds by itself
 * ------------------------------------------------------------------ */

/**
 * Blocks nobody writes: the shop builds them from things it already
 * knows. They appear in the editor as locked rows so the running order
 * on screen is the running order on the page - a list that silently
 * omitted them would have the writer placing their closing line fourth
 * from the end and finding it last.
 */
export const AUTOMATIC_BLOCKS = [
  {
    key: 'table_of_contents',
    title: 'Table of contents',
    note: "Added for you from the workbook's labs",
    /** Rendered after this authored kind. */
    after: 'outcomes' as AuthoredKind,
  },
  {
    key: 'free_bonuses',
    title: 'Free bonuses',
    note: 'From the Free bonuses tab',
    after: 'author_note' as AuthoredKind,
  },
  {
    /* Also anchored to the author note, and listed after the bonuses, so
       the two fall in array order: bonuses, then reviews. */
    key: 'reviews_faq',
    title: 'Reviews and FAQ',
    note: 'Added for you',
    after: 'author_note' as AuthoredKind,
  },
] as const;

/* ------------------------------------------------------------------ *
 * Labels
 * ------------------------------------------------------------------ */

export const BLOCK_LABELS: Record<
  StoryBlockKind,
  { title: string; note: string }
> = {
  big_promise: {
    title: 'Big promise',
    note: 'Headline and one line under it — the result they want',
  },
  sound_familiar: {
    title: 'Sound familiar?',
    note: 'The problem your buyer has, in their words',
  },
  outcomes: {
    title: "What you'll be able to do",
    note: 'Results, not features',
  },
  who_for: {
    title: "Who it's for — and who it's not for",
    note: "Two short lists. Saying who it isn't for builds trust",
  },
  how_it_works: {
    title: 'How it works',
    note: 'Why this workbook gets results',
  },
  author_note: {
    title: 'A note from the author',
    note: 'A short personal message',
  },
  final_push: {
    title: 'Final push',
    note: 'A closing line and the button text',
  },
  text: { title: 'Text', note: 'A heading and a paragraph' },
  list: { title: 'List', note: 'A heading and bullet points' },
  quote: { title: 'Quote', note: 'A line worth pulling out' },
  before_after: { title: 'Before / after', note: 'Two sides, side by side' },
};

/* ------------------------------------------------------------------ *
 * Is it finished?
 * ------------------------------------------------------------------ */

export type BlockStatus = 'done' | 'needs-work' | 'empty' | 'hidden';

const filled = (value: string) => value.trim() !== '';
const anyFilled = (items: string[]) => items.some(filled);

/**
 * How many of a block's required parts are filled, and how many there
 * are. Optional parts - the small label above the big promise, a
 * quote's attribution - are deliberately not counted: a writer who
 * leaves one out has not left the block unfinished.
 */
function parts(block: StoryBlock): { done: number; total: number } {
  switch (block.kind) {
    case 'big_promise':
      return {
        done: [block.headline, block.sub].filter(filled).length,
        total: 2,
      };
    case 'sound_familiar':
    case 'how_it_works':
    case 'author_note':
      return { done: filled(block.body) ? 1 : 0, total: 1 };
    case 'outcomes':
      return { done: anyFilled(block.items) ? 1 : 0, total: 1 };
    case 'who_for':
      return {
        done: [block.forItems, block.notForItems].filter(anyFilled).length,
        total: 2,
      };
    case 'final_push':
      return {
        done: [block.body, block.cta].filter(filled).length,
        total: 2,
      };
    case 'text':
      return { done: filled(block.body) ? 1 : 0, total: 1 };
    case 'list':
      return { done: anyFilled(block.items) ? 1 : 0, total: 1 };
    case 'quote':
      return { done: filled(block.body) ? 1 : 0, total: 1 };
    case 'before_after':
      return {
        done: [block.before, block.after].filter(filled).length,
        total: 2,
      };
  }
}

/**
 * The word on the badge.
 *
 * A switched-off block reads "Hidden" whatever is inside it, because
 * that is the thing the writer most needs to know about it - a finished
 * block nobody can see is the failure this badge exists to prevent.
 */
export function blockStatus(block: StoryBlock): BlockStatus {
  if (!block.on) return 'hidden';
  const { done, total } = parts(block);
  if (done === 0) return 'empty';
  return done < total ? 'needs-work' : 'done';
}

export const STATUS_LABELS: Record<BlockStatus, string> = {
  done: 'Done',
  'needs-work': 'Needs work',
  empty: 'Empty',
  hidden: 'Hidden',
};

/** "4 of 7 done" - counted over the authored blocks only. */
export function storyProgress(blocks: StoryBlock[]): {
  done: number;
  total: number;
} {
  const authored = blocks.filter((block) =>
    (AUTHORED_KINDS as readonly string[]).includes(block.kind),
  );
  return {
    done: authored.filter((block) => blockStatus(block) === 'done').length,
    total: authored.length,
  };
}

/**
 * Whether the storefront should draw this block.
 *
 * Switched on is not enough: an empty block that is technically on would
 * render a heading with nothing under it. The editor and the page ask
 * this same question of the same function, which is the point of it
 * living here rather than in either of them.
 */
export function blockShows(block: StoryBlock): boolean {
  return block.on && parts(block).done > 0;
}

/* ------------------------------------------------------------------ *
 * Starting points
 * ------------------------------------------------------------------ */

/** A new, empty block of a kind. `id` is supplied so callers control it. */
export function emptyBlock(kind: StoryBlockKind, id: string): StoryBlock {
  const on = true;
  switch (kind) {
    case 'big_promise':
      return { id, kind, on, label: '', headline: '', sub: '' };
    case 'sound_familiar':
      return { id, kind, on, body: '' };
    case 'outcomes':
      return { id, kind, on, items: [''] };
    case 'who_for':
      return { id, kind, on, forItems: [''], notForItems: [''] };
    case 'how_it_works':
      return { id, kind, on, body: '' };
    case 'author_note':
      /* Off by default: most workbooks have no author note to make, and
         an empty personal message is worse than none. */
      return { id, kind, on: false, body: '' };
    case 'final_push':
      return { id, kind, on, body: '', cta: '' };
    case 'text':
      return { id, kind, on, heading: '', body: '' };
    case 'list':
      return { id, kind, on, heading: '', items: [''] };
    case 'quote':
      return { id, kind, on, body: '', attribution: '' };
    case 'before_after':
      return { id, kind, on, before: '', after: '' };
  }
}

/** The seven authored blocks, empty, in the order the design lists them. */
export function defaultStory(): StoryBlock[] {
  return AUTHORED_KINDS.map((kind) => emptyBlock(kind, kind));
}

/**
 * Read a story out of the database.
 *
 * Anything that does not parse becomes an empty story rather than an
 * exception. This column predates nothing and will outlive several
 * shapes of this file; a product page that throws because one block
 * grew a field is a worse failure than one that falls back to the
 * Markdown description underneath it.
 */
export function parseStory(value: unknown): StoryBlock[] | null {
  if (value === null || value === undefined) return null;
  const parsed = storySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
