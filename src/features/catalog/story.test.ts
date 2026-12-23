/**
 * story.test.ts
 * The rules a product story follows: when a block counts as finished,
 * when the store draws it, and what happens to stored JSON that has gone
 * bad.
 *
 * These are worth holding down because two screens depend on them
 * agreeing. The editor's badge and the storefront's "should this show?"
 * call the same functions, and the day they stop agreeing is the day a
 * writer marks a page finished and a buyer sees an empty heading.
 */

import { describe, expect, it } from 'vitest';
import {
  AUTHORED_KINDS,
  blockShows,
  blockStatus,
  defaultStory,
  emptyBlock,
  parseStory,
  type StoryBlock,
  storyProgress,
} from './story';

const promise = (over: Partial<Extract<StoryBlock, { kind: 'big_promise' }>>) =>
  ({
    id: 'a',
    kind: 'big_promise',
    on: true,
    label: '',
    headline: '',
    sub: '',
    ...over,
  }) satisfies StoryBlock;

describe('a block status', () => {
  it('is hidden when the block is switched off, however full it is', () => {
    const block = promise({ on: false, headline: 'Full', sub: 'Also full' });
    expect(blockStatus(block)).toBe('hidden');
  });

  it('is empty when nothing required has been written', () => {
    expect(blockStatus(promise({}))).toBe('empty');
  });

  it('ignores the optional label when deciding emptiness', () => {
    /* A label on its own is not a start - the two fields that matter are
       still blank, and telling somebody the block is under way would be
       a lie that costs them a reread later. */
    expect(blockStatus(promise({ label: 'FOR SQL PEOPLE' }))).toBe('empty');
  });

  it('needs work when some of the required fields are filled', () => {
    expect(blockStatus(promise({ headline: 'Only this' }))).toBe('needs-work');
  });

  it('is done when every required field is filled', () => {
    expect(blockStatus(promise({ headline: 'This', sub: 'And this' }))).toBe(
      'done',
    );
  });

  it('treats whitespace as empty', () => {
    expect(blockStatus(promise({ headline: '   ', sub: '\n' }))).toBe('empty');
  });

  it('counts a list block done on one real line', () => {
    const block: StoryBlock = {
      id: 'b',
      kind: 'outcomes',
      on: true,
      items: ['', 'Read a query plan', ''],
    };
    expect(blockStatus(block)).toBe('done');
  });

  it('needs work when only one side of "who it is for" is written', () => {
    const block: StoryBlock = {
      id: 'c',
      kind: 'who_for',
      on: true,
      forItems: ['Analysts'],
      notForItems: [''],
    };
    expect(blockStatus(block)).toBe('needs-work');
  });
});

describe('what the store draws', () => {
  it('draws a block that is on and has something in it', () => {
    expect(blockShows(promise({ headline: 'Something' }))).toBe(true);
  });

  it('does not draw a switched-off block', () => {
    expect(blockShows(promise({ on: false, headline: 'Something' }))).toBe(
      false,
    );
  });

  /*
   * The case this function exists for. "On" alone would render a heading
   * with nothing beneath it, which reads as a broken page rather than an
   * unfinished one.
   */
  it('does not draw a block that is on but empty', () => {
    expect(blockShows(promise({}))).toBe(false);
  });

  it('agrees with the badge: anything marked empty or hidden is not drawn', () => {
    const cases = [
      promise({}),
      promise({ on: false, headline: 'x', sub: 'y' }),
      promise({ headline: 'x' }),
      promise({ headline: 'x', sub: 'y' }),
    ];
    for (const block of cases) {
      const status = blockStatus(block);
      const drawn = blockShows(block);
      expect(drawn).toBe(status !== 'empty' && status !== 'hidden');
    }
  });
});

describe('progress', () => {
  it('starts at none of seven', () => {
    expect(storyProgress(defaultStory())).toEqual({ done: 0, total: 7 });
  });

  /*
   * The exact state the design is drawn in: promise, problem, outcomes
   * and the closing line finished; "who it's for" half done; "how it
   * works" empty; the author note switched off. The header reads
   * "4 of 7 done", and so should this.
   */
  it('reads 4 of 7 for the state in the design', () => {
    const blocks: StoryBlock[] = [
      promise({ headline: 'Find out why', sub: 'Then fix them' }),
      { id: 'b', kind: 'sound_familiar', on: true, body: 'Still slow.' },
      { id: 'c', kind: 'outcomes', on: true, items: ['Read a plan'] },
      {
        id: 'd',
        kind: 'who_for',
        on: true,
        forItems: ['Analysts'],
        notForItems: [''],
      },
      { id: 'e', kind: 'how_it_works', on: true, body: '' },
      { id: 'f', kind: 'author_note', on: false, body: '' },
      {
        id: 'g',
        kind: 'final_push',
        on: true,
        body: 'Stop guessing',
        cta: 'Get it',
      },
    ];
    expect(storyProgress(blocks)).toEqual({ done: 4, total: 7 });
  });

  it('does not count added blocks towards the seven', () => {
    const blocks: StoryBlock[] = [
      ...defaultStory(),
      { id: 'x', kind: 'quote', on: true, body: 'Quotable', attribution: '' },
    ];
    expect(storyProgress(blocks).total).toBe(7);
  });
});

describe('a new story', () => {
  it('has one of each authored block, in the designed order', () => {
    expect(defaultStory().map((block) => block.kind)).toEqual([
      ...AUTHORED_KINDS,
    ]);
  });

  /*
   * Most workbooks have no personal message to make, and an empty one is
   * worse than none - so this block starts switched off and every other
   * one starts on.
   */
  it('starts the author note switched off and the rest on', () => {
    for (const block of defaultStory()) {
      expect(block.on).toBe(block.kind !== 'author_note');
    }
  });
});

describe('reading what was stored', () => {
  it('returns null for a workbook that has no story', () => {
    expect(parseStory(null)).toBeNull();
    expect(parseStory(undefined)).toBeNull();
  });

  it('reads back what it would store', () => {
    const story = defaultStory();
    expect(parseStory(JSON.parse(JSON.stringify(story)))).toEqual(story);
  });

  /*
   * The failure this guards. jsonb hands back whatever was put in, and a
   * product page that throws on one bad block is a worse outcome than
   * one that quietly falls back to the Markdown underneath it.
   */
  it('returns null rather than throwing on a block it does not know', () => {
    expect(parseStory([{ id: 'a', kind: 'carousel', on: true }])).toBeNull();
  });

  it('returns null when a known block is missing a field', () => {
    expect(parseStory([{ id: 'a', kind: 'quote', on: true }])).toBeNull();
  });

  it('returns null for something that is not a list at all', () => {
    expect(parseStory({ kind: 'big_promise' })).toBeNull();
    expect(parseStory('a story')).toBeNull();
  });

  it('refuses a story longer than the cap', () => {
    const many = Array.from({ length: 51 }, (_, index) =>
      emptyBlock('text', `t${index}`),
    );
    expect(parseStory(many)).toBeNull();
  });

  it('accepts a story right at the cap', () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      emptyBlock('text', `t${index}`),
    );
    expect(parseStory(many)).toHaveLength(50);
  });
});
