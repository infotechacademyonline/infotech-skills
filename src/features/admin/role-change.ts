/**
 * admin/role-change.ts
 * May this person change that person's role to this one?
 *
 * Pure, like roles.ts next door, and for a stronger reason than usual.
 * These rules are the ones that keep a shop from being taken over or
 * locked shut, and every one of them is a sentence about ranks and
 * identities - no row, no session, no clock. Kept pure they can be
 * enumerated exhaustively in milliseconds, which matters because the
 * expensive way to discover a gap here is in production, after it has
 * been used.
 *
 * The ownerCount argument is the awkward one, and it is deliberate. The
 * caller has to go and count the owners before asking, which looks like
 * a chore until you consider the alternative: a rule that silently
 * assumes there is always another owner, and a shop with no way back in.
 * Demanding the number makes the caller think about it.
 */
import { roleAtLeast, type UserRole } from '@/features/auth/roles';

export type RoleChangeRefusal =
  | 'same-role'
  | 'own-account'
  | 'last-owner'
  | 'outranks-you'
  | 'above-your-rank';

export type RoleChangeVerdict =
  | { ok: true }
  | { ok: false; reason: RoleChangeRefusal; message: string };

export interface RoleChangeRequest {
  actor: { id: string; role: UserRole };
  target: { id: string; role: UserRole };
  nextRole: UserRole;
  /** How many accounts currently hold 'owner', including the target. */
  ownerCount: number;
}

/**
 * The whole policy, in the order the refusals are checked.
 *
 * Order matters only for which message a person reads when more than one
 * rule applies - every path below refuses either way. It runs from the
 * most specific and most useful explanation to the most general.
 */
export function checkRoleChange(req: RoleChangeRequest): RoleChangeVerdict {
  const { actor, target, nextRole, ownerCount } = req;

  /* Nothing moved, so nothing should be recorded. The same rule the
     revoke and the refund in actions.ts already follow. */
  if (target.role === nextRole) {
    return {
      ok: false,
      reason: 'same-role',
      message: `They are already ${nextRole}.`,
    };
  }

  /*
   * Nobody edits their own rank, in either direction.
   *
   * Promotion is obvious. Demotion matters just as much and is less
   * obvious: it is the single misclick that takes a person's own access
   * away, and the account that could restore it is the one that just
   * lost the ability to.
   */
  if (actor.id === target.id) {
    return {
      ok: false,
      reason: 'own-account',
      message: 'You cannot change your own role. Ask another owner to do it.',
    };
  }

  /*
   * The last owner cannot be moved. This is the rule the whole file
   * exists for.
   *
   * Every other refusal here is an inconvenience that a colleague can
   * undo in ten seconds. This one is different in kind: with no owner,
   * nothing in the running application can ever create one again, and
   * the only way back is a terminal, a production connection string and
   * somebody who knows both. A shop can be locked out of itself by one
   * well-meaning click, permanently, and it would look like tidying up.
   */
  if (target.role === 'owner' && ownerCount <= 1) {
    return {
      ok: false,
      reason: 'last-owner',
      message:
        'This is the only owner. Make somebody else an owner first, ' +
        'or there would be nobody left who can.',
    };
  }

  /*
   * An owner may do anything that survived the checks above. Everyone
   * else is bounded by their own rank, in both directions.
   */
  if (actor.role === 'owner') {
    return { ok: true };
  }

  /*
   * You cannot touch somebody at or above your own level.
   *
   * Without this an admin can demote another admin, which is not a
   * promotion but is still a takeover: remove the people who could
   * object, then act freely. Lateral moves are the quiet half of
   * privilege escalation and need stopping as firmly as upward ones.
   */
  if (roleAtLeast(target.role, actor.role)) {
    return {
      ok: false,
      reason: 'outranks-you',
      message:
        `They are ${target.role}, which is not below your own role. ` +
        'Only an owner can change that.',
    };
  }

  /* And you cannot hand out your own rank or better, which is the
     straightforward escalation this is all guarding against. */
  if (roleAtLeast(nextRole, actor.role)) {
    return {
      ok: false,
      reason: 'above-your-rank',
      message: `Only an owner can make somebody ${nextRole}.`,
    };
  }

  return { ok: true };
}

/**
 * Which roles this actor could choose for this target, for drawing the
 * form.
 *
 * The page could filter the list itself, but then the menu and the
 * server would each hold their own copy of the policy, and the copies
 * would drift. Here, a role that is not offered is one the action would
 * refuse anyway - the menu is a view of the rules rather than a second
 * statement of them.
 */
export function assignableRoles(
  actor: { id: string; role: UserRole },
  target: { id: string; role: UserRole },
  ownerCount: number,
  all: readonly UserRole[],
): UserRole[] {
  return all.filter(
    (nextRole) => checkRoleChange({ actor, target, nextRole, ownerCount }).ok,
  );
}
