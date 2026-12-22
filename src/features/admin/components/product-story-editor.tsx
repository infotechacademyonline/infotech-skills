'use client';

import { useActionState } from 'react';
import { type AdminFormState, saveProductStoryAction } from '../actions';

const EMPTY: AdminFormState = {};

/** Product story editor for an existing workbook. Markdown is the same
 * source the storefront renders, keeping editing and presentation aligned. */
export function ProductStoryEditor({
  id,
  slug,
  description,
}: {
  id: string;
  slug: string;
  description: string;
}) {
  const [state, action, pending] = useActionState(
    saveProductStoryAction,
    EMPTY,
  );

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(17rem,.75fr)]">
      <form
        action={action}
        className="min-w-0 rounded-[1.75rem] border border-border-default bg-bg-raised p-5 shadow-sm sm:p-7"
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="slug" value={slug} />
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-fg text-xl font-semibold tracking-tight">
              Product story
            </h2>
            <p className="text-fg-muted mt-1 max-w-2xl text-sm">
              Write the longer sales copy shown below the buy box. Use headings
              and lists to give the story a clear shape.
            </p>
          </div>
          <span className="rounded-full bg-success/10 px-3 py-1 text-xs font-semibold text-success">
            Markdown editor
          </span>
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          {['## Heading', '- List item', '> Quote'].map((item) => (
            <span
              key={item}
              className="rounded-lg border border-border-default bg-bg-sunken px-2.5 py-1.5 font-mono text-xs text-fg-muted"
            >
              {item}
            </span>
          ))}
        </div>
        <label
          htmlFor="product-story"
          className="text-fg mb-2 block text-sm font-medium"
        >
          Workbook story
        </label>
        <textarea
          id="product-story"
          name="descriptionMd"
          defaultValue={description}
          maxLength={30000}
          rows={22}
          placeholder={
            '## What you will learn\nDescribe the practical outcome.\n\n## Who this workbook is for\n- Learners building hands-on skills\n- Professionals refreshing their workflow\n\n## How it works\nExplain the labs, tools, and expected time.'
          }
          className="min-h-[26rem] w-full resize-y rounded-2xl border border-border-default bg-bg-sunken p-4 text-sm leading-7 text-fg outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div aria-live="polite" className="text-sm">
            {state.error && (
              <span role="alert" className="text-danger">
                {state.error}
              </span>
            )}
            {state.done && (
              <span role="status" className="text-success">
                {state.done}
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={pending}
            className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-fg-on-accent shadow-sm disabled:opacity-60"
          >
            {pending ? 'Saving story…' : 'Save story'}
          </button>
        </div>
      </form>

      <aside className="flex min-w-0 flex-col gap-5">
        <section className="rounded-[1.75rem] bg-navy-950 p-5 text-white shadow-sm sm:p-6">
          <p className="text-sky-300 text-xs font-bold tracking-[.16em] uppercase">
            Where it shows on the page
          </p>
          <div className="mt-5 space-y-2 rounded-2xl bg-white/5 p-3 text-sm">
            {[
              'Buy box + short description',
              'Product story',
              'Workbook contents',
              'Who it’s for',
              'How it works',
              'Reviews and FAQ',
            ].map((item, index) => (
              <div
                key={item}
                className={`rounded-lg px-3 py-2 ${index === 1 ? 'bg-blue-400/20 text-sky-200 ring-1 ring-sky-300/30' : 'bg-white/5 text-slate-300'}`}
              >
                {item}
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-5 text-slate-300">
            Your saved story appears on the workbook page beneath its purchase
            details.
          </p>
        </section>
        <section className="rounded-[1.75rem] border border-border-default bg-bg-raised p-5 shadow-sm sm:p-6">
          <h3 className="text-fg text-lg font-semibold">Writing tips</h3>
          <ol className="text-fg-muted mt-4 space-y-3 text-sm leading-6">
            <li>
              <span className="mr-2 font-bold text-accent">01</span>Lead with
              the result a buyer wants.
            </li>
            <li>
              <span className="mr-2 font-bold text-accent">02</span>Turn
              workbook features into practical outcomes.
            </li>
            <li>
              <span className="mr-2 font-bold text-accent">03</span>Say who it
              is for and what skills it assumes.
            </li>
            <li>
              <span className="mr-2 font-bold text-accent">04</span>Only promise
              what the workbook delivers.
            </li>
          </ol>
        </section>
      </aside>
    </div>
  );
}
