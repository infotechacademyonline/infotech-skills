/**
 * admin/dashboard-math.ts
 * The arithmetic behind the staff dashboard's comparisons, kept away from
 * the database so it can be tested exhaustively.
 *
 * This is separate from stats.ts for the same reason roles.ts is separate
 * from the guard that calls it: "is 40 up or down on 50, and by how much"
 * has a right answer that does not depend on a connection, a clock or a
 * signed-in user. Pure, it can be pinned down in microseconds, including
 * the cases a live database will show you about once a year.
 *
 * The awkward case here is a previous period of zero. Every naive version
 * of this divides by it. The first month of trading is exactly when
 * somebody looks at this page, so "the first month is a divide by zero"
 * is not an edge case, it is the opening scene.
 */

/** Which way a number moved, once it is known that it moved at all. */
export type TrendDirection = 'up' | 'down' | 'flat';

export interface Trend {
  direction: TrendDirection;
  /**
   * Percent change, rounded to a whole number, or null when there is no
   * honest way to express one.
   *
   * Null is not "zero". Going from 0 orders to 7 is not a 700% rise and it
   * is not a 0% rise; it is a rise with no percentage, because there is
   * nothing to be a percentage OF. The page prints "no earlier figure"
   * rather than inventing one, and the type makes that impossible to
   * forget - a number|null forces the caller to handle it.
   */
  percent: number | null;
}

/**
 * Compare this period with the one before it.
 *
 * Both arguments are whole counts or amounts in minor units, never floats,
 * so there is no rounding to reason about on the way in.
 */
export function compare(current: number, previous: number): Trend {
  const direction: TrendDirection =
    current > previous ? 'up' : current < previous ? 'down' : 'flat';

  /*
   * No basis, no percentage - and that includes the flat case where both
   * are zero. "0% change" on a shop that has never sold anything reads as
   * a measurement; it is the absence of one.
   */
  if (previous === 0) {
    return { direction, percent: null };
  }

  return {
    direction,
    percent: Math.round(((current - previous) / previous) * 100),
  };
}

/** One thing the dashboard thinks a human should look at. */
export interface AttentionItem {
  key: string;
  label: string;
  count: number;
  href: string;
  /**
   * 'warn' means money or access is affected right now. 'info' means it is
   * untidy but nobody is stuck.
   *
   * Only two levels, deliberately. A severity scale with five steps turns
   * every judgement into an argument about whether something is a 3 or a
   * 4, and the page only renders two colours anyway.
   */
  tone: 'warn' | 'info';

  /**
   * One sentence on what goes wrong if nobody acts, and what to do.
   *
   * The count and label alone say what is true; they do not say why it
   * matters. "16 on sale with nothing to download" reads as untidy until
   * somebody spells out that a buyer can pay and receive nothing.
   */
  detail: string;

  /** What the button says. A verb, so the next step is never in doubt. */
  action: string;
}

export interface AttentionInput {
  stalePending: number;
  failedPayments: number;
  refunds: number;
  publishedWithoutFile: number;
}

/**
 * Turn raw counts into the "needs attention" list, dropping everything
 * that is at zero.
 *
 * Dropping the zeroes is the whole point. A panel that always shows four
 * rows, three of them reading "0", trains people to skim past it - and the
 * one morning a row says 12, it looks exactly like the mornings it said 0.
 * An empty list is a strong signal precisely because the list is usually
 * empty.
 *
 * The order is fixed rather than sorted by count: a single product that
 * customers have paid for and cannot download matters more than nine
 * abandoned baskets, and sorting by size would bury it.
 */
export function attentionItems(input: AttentionInput): AttentionItem[] {
  const all: AttentionItem[] = [
    {
      key: 'published-without-file',
      label: 'On sale with nothing to download',
      count: input.publishedWithoutFile,
      href: '/admin/products',
      tone: 'warn',
      detail:
        'Buyers could pay and get no file. Upload a PDF or unpublish them.',
      action: 'Upload files',
    },
    {
      key: 'failed-payments',
      label: 'Payments that failed',
      count: input.failedPayments,
      href: '/admin/orders',
      tone: 'warn',
      detail: 'No one was charged. Check the reason and follow up if it helps.',
      action: 'Review',
    },
    {
      key: 'refunds',
      label: 'Refunded in the last 30 days',
      count: input.refunds,
      href: '/admin/orders',
      tone: 'info',
      detail: 'Access was removed with the money. Nothing more is needed.',
      action: 'See them',
    },
    {
      key: 'stale-pending',
      label: 'Checkouts started and abandoned',
      count: input.stalePending,
      href: '/admin/orders',
      tone: 'info',
      detail: 'Someone reached checkout and stopped. No money was taken.',
      action: 'See them',
    },
  ];

  return all.filter((item) => item.count > 0);
}
