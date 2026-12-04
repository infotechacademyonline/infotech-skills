/**
 * logo.tsx
 * The Infotech Skills lockup: the mark, plus the name set in type.
 * Called by: the site header and footer.
 *
 * Why the mark is an image and the words are not
 * ----------------------------------------------
 * The supplied logo is a single raster lockup on a white box, with the
 * name in a mid blue. That blue measures about 2.3:1 against our navy
 * surfaces - unreadable - so the one asset cannot serve both themes, and
 * shipping a light and a dark copy means two files that drift apart.
 *
 * So the circular mark is cropped out with its white background made
 * transparent (it carries its own colour and reads on any surface), and
 * the name is set in our display face. The words then inherit the theme,
 * scale without blurring, are selectable, and are read aloud correctly by
 * a screen reader - none of which is true of text baked into a PNG.
 *
 * `priority` because this sits in the header: it is above the fold on
 * every page, so it should not be lazy-loaded.
 */

import { cn } from 'cn';
import Image from 'next/image';
import markSrc from '../../../public/brand/logo-mark.png';

export function Logo({
  className,
  onNavy = false,
  showWordmark = true,
}: {
  className?: string;
  /** Use the fixed light foreground, for the navy hero and footer. */
  onNavy?: boolean;
  showWordmark?: boolean;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <Image
        src={markSrc}
        alt=""
        /* alt="" because the words beside it already say the name. A
           screen reader announcing "Infotech Skills logo Infotech Skills"
           is the commonest alt-text mistake there is. */
        width={32}
        height={32}
        priority
        className="size-8 shrink-0"
      />
      {showWordmark && (
        <span
          className={cn(
            'font-display tracking-tightest text-[1.0625rem] leading-none font-extrabold',
            onNavy ? 'text-on-navy' : 'text-fg',
          )}
        >
          Infotech
          <span className={onNavy ? 'text-cobalt-300' : 'text-accent'}>
            Skills
          </span>
        </span>
      )}
    </span>
  );
}
