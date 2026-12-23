/**
 * product-story.tsx
 * The buyer's half of the block story: what the editor's blocks look like
 * on the product page.
 * Called by: app/(store)/products/[slug]/page.tsx
 *
 * A server component with no state and no client bundle. Everything it
 * needs is decided before it renders, which is the point of having the
 * shape in the data rather than in Markdown: the page can be sent as
 * HTML with no JavaScript needed to read it.
 *
 * It asks `blockShows` rather than reading `on` itself. A block can be
 * switched on and empty - somebody meant to come back to it - and a
 * heading with nothing under it looks like the page failed to load. The
 * editor's badge and this function are the same judgement, so what the
 * writer saw marked "Empty" is exactly what a buyer does not get.
 */

import { Check, Quote as QuoteIcon, X } from 'lucide-react';
import { blockShows, type StoryBlock } from '../story';

/** Blank lines become paragraphs; a single newline is just a wrap. */
function Prose({ text }: { text: string }) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  return (
    <div className="text-fg-muted max-w-prose space-y-4 leading-relaxed">
      {paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </div>
  );
}

function Heading({ children }: { children: string }) {
  return <h3 className="font-display text-fg text-xl font-bold">{children}</h3>;
}

/** Drops the blank lines a writer left behind in a list. */
const kept = (items: string[]) =>
  items.map((item) => item.trim()).filter(Boolean);

function One({ block }: { block: StoryBlock }) {
  switch (block.kind) {
    case 'big_promise':
      return (
        <section className="space-y-3">
          {block.label.trim() && (
            <p className="text-accent text-xs font-bold tracking-[.16em] uppercase">
              {block.label}
            </p>
          )}
          {block.headline.trim() && (
            <h2 className="font-display text-fg max-w-prose text-2xl font-bold sm:text-3xl">
              {block.headline}
            </h2>
          )}
          {block.sub.trim() && (
            <p className="text-fg-muted max-w-prose text-lg leading-relaxed">
              {block.sub}
            </p>
          )}
        </section>
      );

    case 'sound_familiar':
      return (
        <section className="border-border-default bg-bg-sunken space-y-3 rounded-2xl border p-5 sm:p-6">
          <Heading>Sound familiar?</Heading>
          <Prose text={block.body} />
        </section>
      );

    case 'outcomes':
      return (
        <section className="space-y-3">
          <Heading>What you’ll be able to do</Heading>
          <ul className="max-w-prose space-y-2.5">
            {kept(block.items).map((item) => (
              <li key={item} className="flex gap-3">
                <Check className="text-success mt-0.5 size-5 shrink-0" />
                <span className="text-fg-muted leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      );

    case 'who_for': {
      const forItems = kept(block.forItems);
      const notForItems = kept(block.notForItems);
      return (
        <section className="space-y-4">
          <Heading>Who it’s for</Heading>
          <div className="grid gap-5 sm:grid-cols-2">
            {forItems.length > 0 && (
              <div className="border-border-default bg-bg-raised rounded-2xl border p-5">
                <p className="text-fg mb-3 text-sm font-semibold">
                  This is for you if…
                </p>
                <ul className="space-y-2">
                  {forItems.map((item) => (
                    <li key={item} className="flex gap-2.5">
                      <Check className="text-success mt-0.5 size-4 shrink-0" />
                      <span className="text-fg-muted text-sm leading-relaxed">
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {notForItems.length > 0 && (
              <div className="border-border-default bg-bg-raised rounded-2xl border p-5">
                <p className="text-fg mb-3 text-sm font-semibold">
                  It’s probably not for you if…
                </p>
                <ul className="space-y-2">
                  {notForItems.map((item) => (
                    <li key={item} className="flex gap-2.5">
                      <X className="text-fg-subtle mt-0.5 size-4 shrink-0" />
                      <span className="text-fg-muted text-sm leading-relaxed">
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      );
    }

    case 'how_it_works':
      return (
        <section className="space-y-3">
          <Heading>How it works</Heading>
          <Prose text={block.body} />
        </section>
      );

    case 'author_note':
      return (
        <section className="border-accent bg-bg-sunken rounded-2xl border-l-2 p-5 sm:p-6">
          <p className="text-fg-subtle mb-2 text-xs font-bold tracking-[.16em] uppercase">
            A note from the author
          </p>
          <Prose text={block.body} />
        </section>
      );

    case 'final_push':
      return (
        <section className="bg-navy-900 space-y-4 rounded-2xl p-6 text-white sm:p-8">
          {block.body.trim() && (
            <p className="max-w-prose text-lg leading-relaxed text-white">
              {block.body}
            </p>
          )}
          {block.cta.trim() && (
            /* Points at the buy panel already on this page rather than
               starting a checkout of its own: one purchase path, so the
               price a buyer agreed to is the one they are charged. */
            <a
              href="#buy"
              className="text-fg-on-accent bg-accent inline-flex rounded-xl px-5 py-2.5 text-sm font-semibold"
            >
              {block.cta}
            </a>
          )}
        </section>
      );

    case 'text':
      return (
        <section className="space-y-3">
          {block.heading.trim() && <Heading>{block.heading}</Heading>}
          <Prose text={block.body} />
        </section>
      );

    case 'list':
      return (
        <section className="space-y-3">
          {block.heading.trim() && <Heading>{block.heading}</Heading>}
          <ul className="text-fg-muted marker:text-accent max-w-prose list-disc space-y-2 pl-6 leading-relaxed">
            {kept(block.items).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      );

    case 'quote':
      return (
        <figure className="border-border-default bg-bg-sunken max-w-prose rounded-2xl border p-5 sm:p-6">
          <QuoteIcon className="text-accent mb-2 size-5" />
          <blockquote className="text-fg text-lg leading-relaxed italic">
            {block.body}
          </blockquote>
          {block.attribution.trim() && (
            <figcaption className="text-fg-subtle mt-3 text-sm">
              — {block.attribution}
            </figcaption>
          )}
        </figure>
      );

    case 'before_after':
      return (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="border-border-default bg-bg-raised rounded-2xl border p-5">
            <p className="text-fg-subtle mb-2 text-xs font-bold tracking-[.16em] uppercase">
              Before
            </p>
            <Prose text={block.before} />
          </div>
          <div className="border-accent/40 bg-accent-subtle rounded-2xl border p-5">
            <p className="text-accent mb-2 text-xs font-bold tracking-[.16em] uppercase">
              After
            </p>
            <Prose text={block.after} />
          </div>
        </section>
      );
  }
}

export function ProductStory({ blocks }: { blocks: StoryBlock[] }) {
  const shown = blocks.filter(blockShows);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-col gap-10">
      {shown.map((block) => (
        <One key={block.id} block={block} />
      ))}
    </div>
  );
}
