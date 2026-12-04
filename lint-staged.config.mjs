/**
 * lint-staged.config.mjs
 * Decides which commands run against which staged files before a commit.
 * Called by: .husky/pre-commit
 *
 * Only files staged for the current commit are passed in, so this stays
 * fast and never reformats work unrelated to the change being made.
 */
export default {
  /*
   * One entry covers everything, because Biome already knows which file
   * types it handles.
   *
   *   --write                    apply safe fixes, then re-stage the result
   *   --files-ignore-unknown     skip file types Biome has no parser for
   *                              (images, .env, .md in some setups)
   *   --no-errors-on-unmatched   do not fail when a commit touches only
   *                              files Biome ignores
   */
  '*': [
    'biome check --write --files-ignore-unknown=true --no-errors-on-unmatched',
  ],
};
