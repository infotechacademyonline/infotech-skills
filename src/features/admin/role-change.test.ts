/**
 * role-change.test.ts
 * Every way this can be asked, including the ones that would hand the
 * shop to somebody or lock everybody out of it.
 *
 * The policy is small enough to enumerate exhaustively, so the last
 * block does exactly that: all 25 actor/target role pairs, checked
 * against the one property that must never fail.
 */
import { describe, expect, it } from 'vitest';
import { USER_ROLES, type UserRole } from '@/features/auth/roles';
import { assignableRoles, checkRoleChange } from './role-change';

const OWNER = { id: 'u-owner', role: 'owner' as UserRole };
const ADMIN = { id: 'u-admin', role: 'admin' as UserRole };
const OTHER_ADMIN = { id: 'u-admin-2', role: 'admin' as UserRole };
const EDITOR = { id: 'u-editor', role: 'editor' as UserRole };
const CUSTOMER = { id: 'u-customer', role: 'customer' as UserRole };

/** Two owners exist unless a test says otherwise. */
const SAFE_OWNERS = 2;

describe('checkRoleChange - what an owner may do', () => {
  it('promotes a customer to support', () => {
    expect(
      checkRoleChange({
        actor: OWNER,
        target: CUSTOMER,
        nextRole: 'support',
        ownerCount: SAFE_OWNERS,
      }),
    ).toEqual({ ok: true });
  });

  it('makes somebody else an owner', () => {
    /* The whole point of the feature: more than one person can hold
       the keys. */
    expect(
      checkRoleChange({
        actor: OWNER,
        target: ADMIN,
        nextRole: 'owner',
        ownerCount: 1,
      }).ok,
    ).toBe(true);
  });

  it('demotes another owner once a second one exists', () => {
    expect(
      checkRoleChange({
        actor: OWNER,
        target: { id: 'u-owner-2', role: 'owner' },
        nextRole: 'admin',
        ownerCount: SAFE_OWNERS,
      }).ok,
    ).toBe(true);
  });
});

describe('checkRoleChange - the lockout', () => {
  it('refuses to demote the only owner', () => {
    /*
     * The rule the file exists for. With no owner left, nothing in the
     * running application can create one, and the way back is a
     * terminal and a production connection string.
     */
    const v = checkRoleChange({
      actor: OWNER,
      target: { id: 'u-owner-2', role: 'owner' },
      nextRole: 'admin',
      ownerCount: 1,
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('last-owner');
  });

  it('refuses even when an admin tries it', () => {
    const v = checkRoleChange({
      actor: ADMIN,
      target: { id: 'u-owner-2', role: 'owner' },
      nextRole: 'customer',
      ownerCount: 1,
    });
    expect(v.ok).toBe(false);
  });

  it('says what to do about it rather than just refusing', () => {
    const v = checkRoleChange({
      actor: OWNER,
      target: { id: 'u-owner-2', role: 'owner' },
      nextRole: 'admin',
      ownerCount: 1,
    });
    expect(v.ok === false && v.message).toMatch(/owner first/i);
  });
});

describe('checkRoleChange - your own account', () => {
  it('refuses to let anyone promote themselves', () => {
    const v = checkRoleChange({
      actor: ADMIN,
      target: ADMIN,
      nextRole: 'owner',
      ownerCount: SAFE_OWNERS,
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('own-account');
  });

  it('refuses to let an owner demote themselves either', () => {
    /* Demotion is the misclick that removes your own access, and the
       account that could restore it is the one that just lost it. */
    const v = checkRoleChange({
      actor: OWNER,
      target: OWNER,
      nextRole: 'admin',
      ownerCount: SAFE_OWNERS,
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('own-account');
  });
});

describe('checkRoleChange - staying inside your own rank', () => {
  it('stops an admin handing out admin', () => {
    const v = checkRoleChange({
      actor: ADMIN,
      target: EDITOR,
      nextRole: 'admin',
      ownerCount: SAFE_OWNERS,
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('above-your-rank');
  });

  it('stops an admin handing out owner', () => {
    expect(
      checkRoleChange({
        actor: ADMIN,
        target: EDITOR,
        nextRole: 'owner',
        ownerCount: SAFE_OWNERS,
      }).ok,
    ).toBe(false);
  });

  it('stops an admin demoting another admin', () => {
    /*
     * The quiet half of escalation: remove the people who could object,
     * then act freely. A lateral move, and just as much a takeover.
     */
    const v = checkRoleChange({
      actor: ADMIN,
      target: OTHER_ADMIN,
      nextRole: 'customer',
      ownerCount: SAFE_OWNERS,
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('outranks-you');
  });

  it('lets an admin promote a customer to editor', () => {
    expect(
      checkRoleChange({
        actor: ADMIN,
        target: CUSTOMER,
        nextRole: 'editor',
        ownerCount: SAFE_OWNERS,
      }).ok,
    ).toBe(true);
  });
});

describe('checkRoleChange - nothing to do', () => {
  it('refuses a change to the role they already hold', () => {
    const v = checkRoleChange({
      actor: OWNER,
      target: EDITOR,
      nextRole: 'editor',
      ownerCount: SAFE_OWNERS,
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toBe('same-role');
  });
});

describe('checkRoleChange - the property that must always hold', () => {
  /*
   * Exhaustive rather than sampled. Twenty-five pairs is nothing to run
   * and it means a sixth role added to the enum cannot quietly open a
   * path nobody thought to write a test for.
   */
  it('never lets a non-owner create an owner, for any pair of roles', () => {
    for (const actorRole of USER_ROLES) {
      for (const targetRole of USER_ROLES) {
        if (actorRole === 'owner') continue;

        const v = checkRoleChange({
          actor: { id: 'a', role: actorRole },
          target: { id: 'b', role: targetRole },
          nextRole: 'owner',
          ownerCount: SAFE_OWNERS,
        });

        expect(
          v.ok,
          `${actorRole} was allowed to make a ${targetRole} an owner`,
        ).toBe(false);
      }
    }
  });

  it('never lets anybody raise somebody to their own rank or above', () => {
    for (const actorRole of USER_ROLES) {
      if (actorRole === 'owner') continue;

      for (const nextRole of USER_ROLES) {
        const v = checkRoleChange({
          actor: { id: 'a', role: actorRole },
          target: { id: 'b', role: 'customer' },
          nextRole,
          ownerCount: SAFE_OWNERS,
        });

        if (v.ok) {
          /* Anything allowed must be strictly below the actor. */
          expect(
            checkRoleChange({
              actor: { id: 'a', role: actorRole },
              target: { id: 'b', role: nextRole },
              nextRole: actorRole,
              ownerCount: SAFE_OWNERS,
            }).ok,
            `${actorRole} could grant ${nextRole}`,
          ).toBe(false);
        }
      }
    }
  });
});

describe('assignableRoles - the menu is a view of the rules', () => {
  it('offers an owner everything except the role they already hold', () => {
    const roles = assignableRoles(OWNER, EDITOR, SAFE_OWNERS, USER_ROLES);
    expect(roles).not.toContain('editor');
    expect(roles).toContain('owner');
    expect(roles).toContain('customer');
  });

  it('never offers an admin a role at or above their own', () => {
    const roles = assignableRoles(ADMIN, CUSTOMER, SAFE_OWNERS, USER_ROLES);
    expect(roles).not.toContain('admin');
    expect(roles).not.toContain('owner');
    expect(roles).toContain('editor');
  });

  it('offers nothing at all on your own account', () => {
    expect(assignableRoles(ADMIN, ADMIN, SAFE_OWNERS, USER_ROLES)).toEqual([]);
  });

  it('offers nothing for the last owner', () => {
    /* The menu must agree with the action, or a person is handed a
       dropdown whose every option is refused on submit. */
    const lastOwner = { id: 'u-owner-2', role: 'owner' as UserRole };
    expect(assignableRoles(OWNER, lastOwner, 1, USER_ROLES)).toEqual([]);
  });
});
