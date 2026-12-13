/**
 * labels.ts
 * Database enum values turned into display text.
 *
 * Its own module, not a corner of product-card.tsx, because the cover art
 * needs the type labels too — and a cover importing from the card while the
 * card imports the cover is a circular import. Those do not always fail
 * loudly; they can leave one module holding `undefined` at render time,
 * which is a far worse afternoon than this file.
 */

export const LEVEL_LABELS: Record<string, string> = {
  beginner: 'Beginner',
  beginner_intermediate: 'Beginner–Intermediate',
  intermediate: 'Intermediate',
  all_levels: 'All levels',
};

/**
 * What a buyer is actually getting. The shop sells more than workbooks, so
 * the grid and the cover both have to be able to say which is which.
 */
export const PRODUCT_TYPE_LABELS: Record<string, string> = {
  pdf: 'Workbook',
  bundle: 'Bundle',
  video_course: 'Video course',
  file_pack: 'File pack',
};

/**
 * The type that wears no badge on a card.
 *
 * A label earns its place by telling you something the card does not already
 * say. Every cover in this grid looks like a book, and today almost every
 * product IS one, so stamping "Workbook" on all of them adds a row of
 * identical chips that say nothing — and makes the shop look MORE
 * workbook-only, which is the opposite of the point.
 *
 * So the badge marks the exception, not the rule. The COVER still names the
 * type for everything, because there it replaces text that used to be the
 * hardcoded word "WORKBOOK" — printed even on things that were not one.
 *
 * If workbooks ever stop being the majority, this constant is the one line
 * to revisit.
 */
export const TYPE_BADGE_OMITTED = 'pdf';
