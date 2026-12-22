/**
 * product-cover.tsx
 * Generated cover artwork for a product.
 * Called by: ProductCard and the product page.
 *
 * Blueprint section 4 lists "who makes the cover mockups?" as an open
 * question, so there are no cover images and will not be for a while. The
 * three bad answers are a grey placeholder box (a shop full of them looks
 * broken), a stock photo (a lie about what the product is), and leaving
 * the cards text-only (which is what made the first build look like a
 * spreadsheet).
 *
 * The fourth answer is this: draw a cover from what we already know. Each
 * one is an inline SVG built from the workbook's slug and its track
 * colour, so every workbook has a distinct, consistent, on-brand cover -
 * and Cybersecurity workbooks look like a family, because they share a
 * hue.
 *
 * Inline SVG, not an <img>: no network request, no layout shift, it
 * inherits the theme, and it stays sharp at any size. The whole thing is
 * a server component, so it costs the visitor no JavaScript.
 *
 * Deterministic on purpose. Math.random() here would give a workbook a
 * different cover on every render - and a different one on the server
 * than in the browser, which React reports as a hydration mismatch.
 */

import { cn } from 'cn';
import { PRODUCT_TYPE_LABELS } from '../labels';

/**
 * A small, stable string hash (FNV-1a). Same slug, same number, forever,
 * on any machine - which is the entire requirement.
 */
function hash(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A tiny seeded generator, so one slug yields a repeatable sequence. */
function makeRandom(seed: number) {
  let state = seed || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0xffffffff;
  };
}

const TRACK_VAR: Record<string, string> = {
  'track-cybersecurity': 'var(--isk-track-cybersecurity-700)',
  'track-cloud': 'var(--isk-track-cloud-700)',
  'track-data': 'var(--isk-track-data-700)',
  'track-programming': 'var(--isk-track-programming-700)',
  'track-networking': 'var(--isk-track-networking-700)',
  'track-career': 'var(--isk-track-career-700)',
};

/**
 * What the foot of the cover says.
 *
 * The track, not the product type. A cover reading PLAYBOOK tells a buyer
 * the format, which the page beside it already says twice; the track is
 * what makes a shelf of workbooks read as a family, and it is what the
 * design prints.
 *
 * Short forms, because this line is set at 2.6 letter-spacing on artwork
 * 300 units wide: DATA fits where DATA & ANALYTICS would run off the
 * edge. Keyed off the same allowlist as the colour above, so a token
 * that is not one of ours falls through to the type label rather than
 * printing raw database text onto the artwork.
 */
const TRACK_LABEL: Record<string, string> = {
  'track-cybersecurity': 'CYBERSECURITY',
  'track-cloud': 'CLOUD',
  'track-data': 'DATA',
  'track-programming': 'PROGRAMMING',
  'track-networking': 'NETWORKING',
  'track-career': 'CAREER',
};

export function ProductCover({
  slug,
  title,
  colourToken,
  type,
  className,
}: {
  slug: string;
  title: string;
  /*
   * The cover used to print the word WORKBOOK on everything, which was
   * true until the shop started selling things that are not workbooks.
   * Taking it from the product means a video course cannot be captioned
   * as a book by a constant nobody remembered to look at.
   */
  type: string;
  /*
   * `| undefined` is not noise. tsconfig has exactOptionalPropertyTypes,
   * which distinguishes "the property is absent" from "the property is
   * present and holds undefined". A product with no track passes the
   * second, so the type has to admit it.
   */
  colourToken?: string | undefined;
  className?: string | undefined;
}) {
  const seed = hash(slug);
  const random = makeRandom(seed);
  /* Validated against the same allowlist as the chips: this value becomes
     CSS, and it is read from the database. */
  const accent =
    (colourToken && TRACK_VAR[colourToken]) || 'var(--isk-cobalt-500)';

  /* The track when we know it, the format when we do not. Written with
     ?? rather than || so that a track whose label is an empty string
     would still be respected - it cannot be today, but the next person
     to edit the map above should not have to notice that to stay safe. */
  const footLabel =
    (colourToken ? TRACK_LABEL[colourToken] : undefined) ??
    (PRODUCT_TYPE_LABELS[type] ?? type).toUpperCase();

  /* Use the product name itself when no uploaded thumbnail exists. A
     generated cover should help a buyer recognise the workbook, not make
     them decode initials. Keep the first three words so long names remain
     legible at card size, while the full title is still available to
     assistive technology through the surrounding product heading. */
  const titleLines = title
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);

  /* A seeded arc stack - same idea as the logo's swoosh. */
  /*
     Faint on purpose. These used to start at 0.38, which drew a set of
     white rings straight across the middle of every cover and left the
     title fighting them for the eye. The design wants a flat panel with
     the texture only just perceptible, so the stack starts a little
     under a sixth of that and fades to almost nothing. */
  const arcs = Array.from({ length: 5 }, (_, i) => ({
    r: 120 + i * 46 + Math.round(random() * 26),
    o: 0.16 - i * 0.025,
  }));
  const tiltDeg = Math.round(random() * 40 - 20);
  const dotX = 60 + Math.round(random() * 180);

  const gradientId = `cover-grad-${seed.toString(36)}`;
  const clipId = `cover-clip-${seed.toString(36)}`;

  return (
    <svg
      viewBox="0 0 300 400"
      className={cn('h-full w-full', className)}
      role="img"
      /* The cover shows the title, which the card also prints beside it.
         Naming the workbook here would make a screen reader read it
         twice, so it is described as what it is instead. */
      aria-label={`Cover artwork for ${title}`}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={accent} />
          <stop offset="100%" stopColor="var(--isk-navy-900)" />
        </linearGradient>
        <clipPath id={clipId}>
          <rect width="300" height="400" rx="0" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect width="300" height="400" fill={`url(#${gradientId})`} />

        {/* The seeded arcs, tilted so no two covers sit the same way. */}
        <g
          transform={`rotate(${tiltDeg} 150 200)`}
          fill="none"
          stroke="#ffffff"
          strokeWidth="1"
        >
          {arcs.map((a) => (
            <circle key={a.r} cx={dotX} cy="330" r={a.r} opacity={a.o} />
          ))}
        </g>

        {/* A faint grid, echoing the one behind the dark sections. */}
        <g stroke="#ffffff" strokeWidth="0.5" opacity="0.05">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <line key={`v${i}`} x1={i * 60} y1="0" x2={i * 60} y2="400" />
          ))}
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <line key={`h${i}`} x1="0" y1={i * 60} x2="300" y2={i * 60} />
          ))}
        </g>

        {/* The red dot from the logo, used once, as a signature. */}
        <circle cx="248" cy="62" r="7" fill="#c00000" />

        <text
          x="30"
          y="54"
          fill="#ffffff"
          opacity="0.72"
          fontSize="11"
          letterSpacing="2.6"
          fontFamily="var(--isk-font-mono)"
        >
          INFOTECH SKILLS
        </text>

        {titleLines.map((line, index) => (
          <text
            key={line}
            x="30"
            y={260 + index * 35}
            fill="#ffffff"
            fontSize="30"
            fontWeight="800"
            letterSpacing="-0.8"
            fontFamily="var(--isk-font-display)"
            opacity="0.96"
          >
            {line}
          </text>
        ))}

        <text
          x="30"
          y="364"
          fill="#ffffff"
          opacity="0.62"
          fontSize="11"
          letterSpacing="2.6"
          fontFamily="var(--isk-font-mono)"
        >
          {footLabel}
        </text>
      </g>
    </svg>
  );
}
