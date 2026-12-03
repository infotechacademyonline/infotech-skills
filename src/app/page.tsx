/**
 * page.tsx (home, placeholder)
 * A temporary page that proves the scaffold works: fonts load, design tokens
 * resolve, dark mode follows the operating system, and Tailwind compiles.
 * It gets replaced by the real animated home page in Phase 1.
 * Called by: Next.js for the route "/".
 */

/* The palette swatches we want to eyeball. Each one names a semantic token,
   not a hex code — exactly as real components will. */
const SWATCHES = [
  { label: 'accent', className: 'bg-accent text-fg-on-accent' },
  { label: 'member', className: 'bg-member text-fg-on-accent' },
  { label: 'success', className: 'bg-success text-fg-on-accent' },
  { label: 'warning', className: 'bg-warning text-fg-on-accent' },
  { label: 'danger', className: 'bg-danger text-fg-on-accent' },
  { label: 'navy-950', className: 'bg-navy-950 text-sky-300' },
] as const;

const FOUNDATIONS = [
  ['Framework', 'Next.js 16.4 App Router'],
  ['Language', 'TypeScript 7.0, strict'],
  ['Styling', 'Tailwind CSS 4.3 on CSS variables'],
  ['Fonts', 'Inter + JetBrains Mono, self-hosted'],
  ['Theme', 'Light and dark from one token file'],
] as const;

export default function HomePage() {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-10 px-4 py-16"
    >
      <header className="flex flex-col gap-3">
        <p className="font-mono text-sm tracking-wide text-accent">
          Phase 0 · step 0.3
        </p>
        <h1 className="text-4xl font-semibold sm:text-5xl">
          Infotech&nbsp;Skills
        </h1>
        <p className="max-w-prose text-lg text-fg-muted">
          The foundation is in place. Nothing here is the real store yet — this
          page exists only to prove the plumbing works before we build on it.
        </p>
      </header>

      <section
        aria-labelledby="tokens-heading"
        className="rounded-lg border border-border-default bg-bg-raised p-6 shadow-sm"
      >
        <h2 id="tokens-heading" className="mb-4 text-xl font-semibold">
          Design tokens
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SWATCHES.map((swatch) => (
            <li
              key={swatch.label}
              className={`${swatch.className} flex h-20 items-end rounded-md p-3 font-mono text-xs`}
            >
              {swatch.label}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-fg-subtle">
          Switch your operating system between light and dark mode — every
          colour on this page follows, because components reference roles rather
          than hex codes.
        </p>
      </section>

      <section
        aria-labelledby="foundations-heading"
        className="rounded-lg border border-border-default bg-bg-raised p-6 shadow-sm"
      >
        <h2 id="foundations-heading" className="mb-4 text-xl font-semibold">
          What is wired up
        </h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          {FOUNDATIONS.map(([term, detail]) => (
            <div key={term} className="flex flex-col">
              <dt className="text-sm font-medium text-fg-subtle">{term}</dt>
              <dd className="text-base">{detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <footer className="text-sm text-fg-subtle">
        Next: Biome and a pre-commit hook, then Docker Compose with Postgres.
      </footer>
    </main>
  );
}
