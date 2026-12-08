/**
 * auth-shell.tsx
 * The frame the sign-in and sign-up forms sit in.
 * Called by: sign-in/page.tsx and sign-up/page.tsx.
 *
 * A server component. It ships no JavaScript of its own - the only
 * interactive things on these routes are the forms themselves, which are
 * passed in as children and bring their own.
 *
 * Why a split panel rather than a centred box
 * -------------------------------------------
 * The old pages were a narrow column on an empty page: correct, but it
 * read like a form in a vacuum. A sign-in page is often the first screen
 * somebody sees after clicking an email, and on a store it is the moment
 * where a person decides whether this outfit looks like it will still
 * exist next year. So the left half states what an account is actually
 * for, in the brand's own surroundings, while the right half stays a
 * plain, uncluttered form.
 *
 * The panel is `hidden lg:flex` - below that width it is not shown at
 * all. This is not laziness. On a phone the form is the entire job, and
 * pushing it below a screenful of decoration to reach the password field
 * would be a worse page for the person most likely to be in a hurry. The
 * reassurance is nice to have; the form is the point.
 *
 * `aria-hidden` on the panel's artwork, not the panel: the words in it
 * are real content a screen reader should reach, and only the canvas and
 * the grid wash are decoration.
 */

import { cn } from 'cn';
import { Check } from 'lucide-react';
import { HeroNetwork } from '@/components/visual/hero-network';

/*
 * The three claims on the panel.
 *
 * Each is something the product actually does today. None of them is a
 * number, a testimonial or a logo wall, because those would all have to
 * be invented - and an invented "trusted by 10,000 learners" is not
 * placeholder copy, it is a false claim that ships.
 */
const PROMISES = [
  'Your workbooks stay in your library for good.',
  'Download them again whenever you need to.',
  'Work on screen, or print and write on them.',
] as const;

export function AuthShell({
  title,
  lead,
  panelHeading,
  children,
}: {
  title: string;
  lead: string;
  /** The panel's own headline, so each route can set the tone. */
  panelHeading: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
      <div
        /* `items-stretch` so the two halves are always the same height,
           whichever one happens to be taller. */
        className={cn(
          'border-border-default bg-bg-raised grid items-stretch overflow-hidden',
          'rounded-2xl border shadow-xl lg:grid-cols-[0.9fr_1fr]',
        )}
      >
        {/* ----------------------------- Panel ----------------------------- */}
        <aside className="bg-navy-900 relative hidden flex-col justify-between gap-10 overflow-hidden p-10 lg:flex">
          <div
            aria-hidden="true"
            className="isk-grid-bg absolute inset-0 opacity-60"
          />
          <HeroNetwork className="isk-fade-edges absolute inset-0 h-full w-full" />

          {/* No logo here on purpose. The site header already carries it
              directly above this panel, and a second copy a few hundred
              pixels below the first adds nothing but noise. */}
          <div className="relative flex flex-col gap-6">
            <h2 className="font-display text-on-navy text-2xl leading-tight font-extrabold">
              {panelHeading}
            </h2>

            <ul className="flex list-none flex-col gap-4 p-0">
              {PROMISES.map((promise) => (
                <li key={promise} className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-white/15">
                    <Check
                      className="text-on-navy size-3"
                      aria-hidden="true"
                      strokeWidth={3}
                    />
                  </span>
                  <span className="text-on-navy-muted text-sm leading-relaxed">
                    {promise}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-on-navy-subtle relative text-xs">
            Built by the team behind Infotech Academy and IRSL Consulting.
          </p>
        </aside>

        {/* ------------------------------ Form ----------------------------- */}
        <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-12">
          <h1 className="text-fg mb-2 text-3xl font-bold tracking-tight">
            {title}
          </h1>
          <p className="text-fg-muted mb-8 text-base">{lead}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
