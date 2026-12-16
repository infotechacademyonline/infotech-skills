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
  pdf: 'Playbook',
  bundle: 'Bundle',
  video_course: 'Video course',
  file_pack: 'File pack',
};
