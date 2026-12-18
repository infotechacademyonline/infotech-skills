/**
 * page-chrome.tsx
 * The parts every staff list page repeats: the title block, the row of
 * four figures, the filter pills, and the empty state.
 *
 * Shared because the design repeats them exactly, and four copies of a
 * stat card drift apart within a month - one gets a new tone, another
 * keeps the old padding, and the screens stop looking like one product.
 *
 * Server components, all of them. Nothing here needs the browser: the
 * filter pills are links, which is what makes a filtered view something
 * staff can send to a colleague.
 */
import { cn } from 'cn';
import Link from 'next/link';
import type { ReactNode } from 'react';

export type StatTone = 'plain' | 'dark' | 'danger' | 'warning' | 'success';

const STAT_SHELL: Record<StatTone, string> = {
  plain: 'border-border-default bg-bg-raised',
  dark: 'border-navy-900 bg-navy-900',
  danger: 'border-danger/25 bg-danger/5',
  warning: 'border-warning/30 bg-warning/5',
  success: 'border-success/25 bg-success/5',
};

const STAT_LABEL: Record<StatTone, string> = {
  plain: 'text-fg-muted',
  dark: 'text-on-navy-muted',
  danger: 'text-danger',
  warning: 'text-fg-on-warm',
  success: 'text-fg-muted',
};

const STAT_VALUE: Record<StatTone, string> = {
  plain: 'text-fg',
  dark: 'text-on-navy',
  danger: 'text-danger',
  warning: 'text-warning',
  success: 'text-success',
};

/** One of the four figures across the top of a staff page. */
export function PageStat({
  label,
  value,
  tone = 'plain',
}: {
  label: string;
  value: ReactNode;
  tone?: StatTone;
}) {
  return (
    <div className={cn('rounded-2xl border p-5', STAT_SHELL[tone])}>
      <p className={cn('text-sm', STAT_LABEL[tone])}>{label}</p>
      <p
        className={cn(
          'mt-2 text-3xl font-bold tracking-tight',
          STAT_VALUE[tone],
        )}
      >
        {value}
      </p>
    </div>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return (
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {children}
    </div>
  );
}

/** The heading block: eyebrow, title, one line saying what the page is for. */
export function PageHead({
  eyebrow,
  title,
  blurb,
  actions,
}: {
  eyebrow?: string;
  title: string;
  blurb: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-fg mt-1 text-4xl font-bold tracking-tight">
          {title}
        </h1>
        <p className="text-fg-muted mt-2 max-w-2xl text-sm">{blurb}</p>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export interface FilterTab {
  key: string;
  label: string;
  /** Shown beside the label. Omit where a count would be meaningless. */
  count?: number;
  href: string;
}

/**
 * The pill row that filters a list.
 *
 * Links, not buttons with state. A filtered list is a thing staff send
 * to each other - "look at the failed ones" - and that only works if the
 * filter is in the URL. It also means the back button behaves.
 */
export function FilterTabs({
  tabs,
  active,
  label,
}: {
  tabs: FilterTab[];
  active: string;
  label: string;
}) {
  return (
    <nav
      aria-label={label}
      className="border-border-default bg-bg-sunken flex flex-wrap gap-1 rounded-2xl border p-1"
    >
      {tabs.map((tab) => {
        const current = tab.key === active;

        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={current ? 'true' : undefined}
            className={cn(
              'rounded-xl px-3 py-2 text-sm transition-colors',
              current
                ? 'bg-bg-raised text-fg font-semibold shadow-sm'
                : 'text-fg-muted hover:text-fg',
            )}
          >
            {tab.label}
            {tab.count === undefined ? null : (
              <span
                className={cn(
                  'ml-1.5 text-xs',
                  current ? 'text-accent font-bold' : 'text-fg-subtle',
                )}
              >
                {tab.count}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** What a list shows when the filter matches nothing. */
export function EmptyState({
  title,
  blurb,
  icon,
}: {
  title: string;
  blurb: string;
  icon?: ReactNode;
}) {
  return (
    <div className="border-border-default grid place-items-center rounded-2xl border border-dashed px-6 py-14 text-center">
      {icon ? (
        <span className="bg-bg-raised text-accent border-border-default mb-4 grid size-12 place-items-center rounded-2xl border shadow-sm">
          {icon}
        </span>
      ) : null}
      <p className="text-fg font-semibold">{title}</p>
      <p className="text-fg-muted mt-1 max-w-sm text-sm">{blurb}</p>
    </div>
  );
}

/**
 * "6 of 16 shown", with the two buttons.
 *
 * The count is of the WHOLE filtered set, not of this page. Staff use it
 * to decide whether the thing they are hunting for is further down, and
 * a footer that only counts the visible rows cannot answer that.
 */
export function Pager({
  shown,
  total,
  previousHref,
  nextHref,
  noun,
  one,
}: {
  shown: number;
  total: number;
  previousHref: string | null;
  nextHref: string | null;
  /** Plural, as in "orders". */
  noun: string;
  /** Singular, when it differs by more than dropping the s. */
  one?: string;
}) {
  if (total === 0) return null;

  /* "All 1 people" is the sort of line that makes a careful reader
     wonder what else on the screen was never looked at. */
  const word = total === 1 ? (one ?? noun.replace(/s$/, '')) : noun;

  return (
    <div className="border-border-default flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4">
      <p className="text-fg-muted text-sm">
        {shown === total
          ? `All ${total} ${word}`
          : `${shown} of ${total} ${word} shown`}
      </p>

      <div className="flex gap-2">
        <PagerLink href={previousHref}>Previous</PagerLink>
        <PagerLink href={nextHref}>Next</PagerLink>
      </div>
    </div>
  );
}

function PagerLink({
  href,
  children,
}: {
  href: string | null;
  children: ReactNode;
}) {
  /*
   * A dead end is a <span>, not a disabled <a>. An anchor without an
   * href is not focusable and announces as plain text anyway, so the
   * span is the honest version of what is already happening.
   */
  if (!href) {
    return (
      <span className="border-border-default text-fg-subtle cursor-not-allowed rounded-xl border px-3 py-2 text-sm">
        {children}
      </span>
    );
  }

  return (
    <Link
      href={href}
      className="border-border-default text-fg hover:border-accent hover:text-accent rounded-xl border px-3 py-2 text-sm font-medium transition-colors"
    >
      {children}
    </Link>
  );
}
