/**
 * admin/roles.ts
 * Which staff role may do what, in one place.
 *
 * Kept out of the guard so a Client Component can ask the same question
 * when deciding whether to draw a button. The answer here decides what
 * is SHOWN; `requireAdmin` on the server decides what is ALLOWED, and
 * the two are deliberately separate - a hidden button is a courtesy, not
 * a control.
 */
import { roleAtLeast } from '@/features/auth/roles';

/** Refunding takes money out of the business, so: admin and above. */
export function canRefund(role: unknown): boolean {
  return roleAtLeast(role, 'admin');
}

/** Putting things on sale, and choosing which file ships: editor and above. */
export function canEditCatalog(role: unknown): boolean {
  return roleAtLeast(role, 'editor');
}
