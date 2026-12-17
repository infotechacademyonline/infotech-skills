import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';

export function LegalPage({
  eyebrow,
  title,
  updated,
  children,
}: {
  eyebrow: string;
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 lg:py-16">
      <Card className="border-warm/30 bg-warm-subtle mb-8 p-5">
        <p className="text-warm text-xs font-semibold tracking-[0.18em] uppercase">
          Draft for review
        </p>
        <p className="text-fg-muted mt-1 text-sm">
          This page is a product implementation draft, not legal advice. Have
          your counsel and tax adviser approve the final language before launch.
        </p>
      </Card>

      <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
        {eyebrow}
      </p>
      <h1 className="font-display text-fg mt-2 text-4xl font-extrabold tracking-tight sm:text-5xl">
        {title}
      </h1>
      <p className="text-fg-subtle mt-3 text-xs">Last updated: {updated}</p>
      <article className="text-fg-muted prose prose-slate mt-10 max-w-none text-sm leading-relaxed">
        {children}
      </article>
    </main>
  );
}

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-border-default mb-8 border-t pt-6">
      <h2 className="text-fg mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}
