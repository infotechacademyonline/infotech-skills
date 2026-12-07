/**
 * types/next-assets.d.ts
 * Tells TypeScript that importing an image file is a legal thing to do.
 * Read by: tsc, via the `**\/*.ts` glob in tsconfig.json.
 *
 * Why this file has to exist
 * -------------------------
 * `src/components/brand/logo.tsx` does this:
 *
 *     import markSrc from '../../../public/brand/logo-mark.png';
 *
 * A PNG is not TypeScript. On its own that line is an error - TS2307,
 * "cannot find module". Next.js supplies the missing declaration through
 * `next/image-types/global`, which types an image import as a
 * StaticImageData object (src, width, height, blurDataURL) rather than a
 * plain string, so `<Image src={markSrc} />` can size itself without us
 * repeating the dimensions.
 *
 * Next normally references that for you from `next-env.d.ts`. The catch is
 * that `next-env.d.ts` is GENERATED - by `next dev` and `next build` - and
 * `.gitignore` excludes it, which is what the Next.js template tells you to
 * do, and correct: the file now also imports `./.next/types/routes.d.ts`,
 * which does not exist until something has been built. Committing it would
 * break a fresh checkout outright and churn in every diff besides.
 *
 * The consequence is that a clean clone has no image declaration until a
 * build has run. `pnpm typecheck` runs BEFORE any build in CI, so it failed
 * there while passing on every developer machine, where `next dev` had long
 * since written the file. That is the whole class of bug worth remembering:
 * a check that leans on generated state is not really checking a clone.
 *
 * So we commit the one reference we depend on. It is three words long, it
 * is version-controlled, and it works before anything has been built.
 */

/// <reference types="next/image-types/global" />
