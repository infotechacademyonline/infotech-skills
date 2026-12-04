/**
 * cn.ts
 * Joins class names, dropping anything falsy.
 * Called by: every component that has conditional styling.
 *
 * This exists so a component can write
 *   cn('rounded-md', isActive && 'bg-accent', className)
 * instead of building a string with template literals and ending up with
 * stray spaces or the literal word "false" in the class attribute.
 *
 * What it deliberately does NOT do is resolve Tailwind conflicts. If you
 * pass both `p-2` and `p-4`, both land in the attribute and CSS source
 * order decides, which is not what you meant. The usual fix is the
 * `tailwind-merge` package; we are not adding a dependency for a problem we
 * do not have yet. The rule instead: a component owns its own layout
 * classes, and `className` from outside is for spacing and placement.
 */
export type ClassValue = string | false | null | undefined;

export function cn(...parts: ClassValue[]): string {
  return parts.filter(Boolean).join(' ');
}
