/**
 * logo.tsx
 * The Infotech Skills logo: the supplied lockup, used as supplied.
 * Called by: the site header, the footer and the mobile nav.
 *
 * Why the whole lockup, rather than the mark plus re-set type
 * -----------------------------------------------------------
 * An earlier version cropped the circular mark out of the artwork and
 * re-set the name in the site's own display face. That solved a contrast
 * worry but quietly replaced the brand's wordmark with a different one -
 * the serif INFOTECHSKILLS is part of the identity, and a lookalike in
 * another typeface is not the logo. So the supplied lockup is used whole.
 *
 * About the contrast worry, which was overstated
 * ----------------------------------------------
 * The wordmark measures #0074d6. Against the navy surfaces that is
 * 3.98:1, not the 2.3:1 the old comment here claimed. Three things follow:
 *
 *   - WCAG 1.4.3 exempts logotypes outright: "Text that is part of a logo
 *     or brand name has no contrast requirement." So there is no rule
 *     being bent here.
 *   - 3.98:1 clears the 3:1 bar that large text has to meet anyway, and
 *     the lockup is rendered well above large-text size.
 *   - The name is also carried in real text, by the `alt` below and by
 *     the link's accessible name, so nobody depends on reading the pixels.
 *
 * The `alt` is NOT empty, and that is a change from the previous version.
 * Before, the words sat beside the image as live text, so alt="" was
 * correct - describing the image would have made a screen reader say the
 * name twice. Now the words ARE the image, so the alt text is the only
 * place the name exists. An empty alt here would leave the link silent.
 *
 * `priority` because this sits in the header: it is above the fold on
 * every page, so it should not be lazy-loaded.
 */

import { cn } from 'cn';
import Image from 'next/image';
import lockupSrc from '../../../public/brand/logo-lockup.png';
import markSrc from '../../../public/brand/logo-mark.png';

export function Logo({
  className,
  onNavy = false,
  /**
   * Show the mark alone, without the wordmark. For tight spaces; the
   * caller must then supply the name some other way, or the link loses
   * its accessible name.
   */
  markOnly = false,
}: {
  className?: string;
  /** Kept for callers on the navy hero and footer. */
  onNavy?: boolean;
  markOnly?: boolean;
}) {
  if (markOnly) {
    return (
      <Image
        src={markSrc}
        alt="Infotech Skills"
        width={32}
        height={32}
        priority
        className={cn('size-8 shrink-0', className)}
      />
    );
  }

  return (
    <Image
      src={lockupSrc}
      alt="Infotech Skills"
      /* The intrinsic size is 1034x194. Next uses these to reserve the
         right space before the file arrives, which is what stops the
         header jolting sideways as it loads; the CSS height below is what
         actually sizes it on screen. */
      width={1034}
      height={194}
      priority
      className={cn(
        /* `self-start` is load-bearing, not tidiness. A flex column's
           default `align-items: stretch` makes a direct child fill the
           cross axis, so in the footer this image was being pulled to
           384px wide while `h-7` held the height - a visibly squashed
           logo. `w-auto` does not prevent that; opting out of the
           stretch does. Outside a flex or grid parent it does nothing.

           `h-7` sits in the base list rather than behind a `??` so that
           a caller passing className still gets a height. cn() is
           tailwind-merge-backed, so an explicit `h-9` from a caller
           replaces this rather than fighting it. */
        'h-7 w-auto shrink-0 self-start',
        /* A touch more brightness on navy. This lifts the mid blue off a
           dark background without shifting its hue - the logo is still
           the logo, just not sunk into the surface. */
        onNavy && 'brightness-110',
        className,
      )}
    />
  );
}
