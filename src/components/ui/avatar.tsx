/**
 * ui/avatar.tsx
 * Initials in a coloured circle, and a stack of them.
 * Called by: the staff dashboard, later the users and orders screens.
 *
 * No photographs. The shop never asks for one, so every avatar here is
 * derived from what we already hold - a name, or failing that an email.
 * That keeps a face from appearing next to a customer who never agreed
 * to have one.
 *
 * The colour is derived too, from the same string, so the same person is
 * the same colour on every screen without storing anything. A random
 * colour per render would make a list of people shimmer on every reload
 * and defeat the one job the colour has: being recognisable.
 */
import { cn } from 'cn';

/**
 * Up to two letters.
 *
 * A name gives first and last initial; a single-word name gives one. An
 * email falls back to the part before the @, which is a poor name but a
 * reliable one - and better than a blank circle, which reads as a
 * missing image rather than a person.
 */
/**
 * What to call somebody on screen.
 *
 * `name ?? email` is the obvious version and it is wrong: `??` only
 * catches null and undefined, and a user row whose name is an empty
 * string is extremely common - the sign-up form does not insist on one,
 * and Better Auth writes '' rather than null. The obvious version
 * renders those people as a blank space where a name should be, which
 * is how a table of orders ends up with rows that look broken.
 *
 * Trimmed, so a name of three spaces counts as absent too.
 */
export function displayNameOf(name: string | null, email: string): string {
  return (name ?? '').trim() || email;
}

export function initialsOf(name: string | null, email: string): string {
  const source = (name ?? '').trim();

  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '';
    const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';

    return (first + last).toUpperCase();
  }

  const local = email.split('@')[0] ?? '';
  /* "marcus.reed" reads better as MR than as MA. */
  const chunks = local.split(/[._-]+/).filter(Boolean);

  if (chunks.length > 1) {
    return ((chunks[0]?.[0] ?? '') + (chunks[1]?.[0] ?? '')).toUpperCase();
  }

  return (local.slice(0, 2) || '?').toUpperCase();
}

/*
 * A fixed palette rather than a generated hue.
 *
 * Generated hues wander into colours this interface already uses for
 * meaning - a red avatar beside a failed payment reads as part of the
 * warning. These six are all drawn from the brand's own range and none
 * of them is a status colour.
 */
const TONES = [
  'bg-accent/15 text-accent',
  'bg-cobalt-400/20 text-cobalt-300',
  'bg-success/15 text-success',
  'bg-navy-700/15 text-navy-700',
  'bg-warm-subtle text-fg-on-warm',
  'bg-accent-subtle text-accent',
] as const;

/** A small stable hash, so one person keeps one colour everywhere. */
function toneFor(key: string): string {
  let hash = 0;

  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 100_000;
  }

  return TONES[hash % TONES.length] as string;
}

const SIZES = {
  sm: 'size-7 text-[10px]',
  md: 'size-9 text-xs',
  lg: 'size-12 text-sm',
} as const;

export function Avatar({
  name,
  email,
  size = 'md',
  className,
}: {
  name: string | null;
  email: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const initials = initialsOf(name, email);

  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-bold',
        SIZES[size],
        toneFor(email),
        className,
      )}
      /*
       * The initials are decoration: the name is already written beside
       * them in every place this is used, and a screen reader announcing
       * "M R" before "Marcus Reed" is noise.
       */
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

/**
 * Overlapping circles with a "+N" when there are more.
 *
 * The count is the real total, not the number of circles. Showing "+6"
 * when nine people signed up and three are drawn is the whole point -
 * the stack is a glance, the number is the fact.
 */
export function AvatarStack({
  people,
  total,
  label,
  max = 3,
}: {
  people: { name: string | null; email: string }[];
  total: number;
  label: string;
  max?: number;
}) {
  const shown = people.slice(0, max);
  const rest = Math.max(0, total - shown.length);

  if (shown.length === 0) return null;

  return (
    <span className="flex items-center" aria-label={label} role="img">
      {shown.map((person) => (
        <Avatar
          key={person.email}
          name={person.name}
          email={person.email}
          size="sm"
          /* Each circle sits over the one before, with a ring to separate
             them; without the ring they merge into one blob. */
          className="ring-bg-raised -ml-2 ring-2 first:ml-0"
        />
      ))}

      {rest > 0 ? (
        <span
          className="bg-navy-900 text-on-navy ring-bg-raised -ml-2 grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-bold ring-2"
          aria-hidden="true"
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
