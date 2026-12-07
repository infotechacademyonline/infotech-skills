/**
 * roles.test.ts
 * Tests for the role ranking.
 * Run by: `pnpm test` (node project — pure logic, no DOM, no database).
 *
 * Five roles means twenty-five ordered pairs, which is few enough to check
 * ALL of them rather than picking examples. That matters more here than
 * almost anywhere else in the codebase: a sampled test of an access check
 * passes happily while the one pair nobody sampled is the one that lets a
 * customer into the refunds screen.
 *
 * The expected answer is computed from the roles' positions rather than
 * written out as a 25-line table, which deserves a word of defence —
 * normally a test that recomputes the implementation tests nothing. What is
 * being pinned here is not the arithmetic, it is the ORDER: that the list
 * runs customer → support → editor → admin → owner and that privilege rises
 * along it. The explicit cases below guard the ordering itself, and the
 * exhaustive loop then guarantees no pair contradicts it.
 */
import { describe, expect, it } from 'vitest';
import {
  ADMIN_PANEL_MIN_ROLE,
  canUseAdminPanel,
  isUserRole,
  roleAtLeast,
  USER_ROLES,
  type UserRole,
} from './roles';

describe('USER_ROLES', () => {
  it('is the five roles from blueprint section 17, least privileged first', () => {
    expect(USER_ROLES).toEqual([
      'customer',
      'support',
      'editor',
      'admin',
      'owner',
    ]);
  });
});

describe('isUserRole', () => {
  it.each(USER_ROLES)('accepts %s', (role) => {
    expect(isUserRole(role)).toBe(true);
  });

  /*
   * The last three are the ones that matter. A role arrives as a string
   * from the database, and these are the shapes a bug or an attacker
   * produces: a near-miss, a prototype property that `in` would once have
   * found, and the absence of a value entirely.
   */
  it.each([
    ['an unknown word', 'superuser'],
    ['a near miss', 'Admin'],
    ['an empty string', ''],
    ['a prototype property', 'toString'],
    ['a number', 3],
    ['null', null],
    ['undefined', undefined],
    ['an object', { role: 'owner' }],
  ])('rejects %s', (_label, value) => {
    expect(isUserRole(value)).toBe(false);
  });
});

describe('roleAtLeast', () => {
  it('lets every role be itself', () => {
    for (const role of USER_ROLES) {
      expect(roleAtLeast(role, role)).toBe(true);
    }
  });

  /*
   * The ordering, stated outright. If someone reorders USER_ROLES these
   * fail, which is the point — the loop below would quietly agree with any
   * order at all.
   */
  it('ranks support above customer', () => {
    expect(roleAtLeast('support', 'customer')).toBe(true);
    expect(roleAtLeast('customer', 'support')).toBe(false);
  });

  it('ranks editor above support', () => {
    expect(roleAtLeast('editor', 'support')).toBe(true);
    expect(roleAtLeast('support', 'editor')).toBe(false);
  });

  it('ranks admin above editor', () => {
    expect(roleAtLeast('admin', 'editor')).toBe(true);
    expect(roleAtLeast('editor', 'admin')).toBe(false);
  });

  it('ranks owner above admin', () => {
    expect(roleAtLeast('owner', 'admin')).toBe(true);
    expect(roleAtLeast('admin', 'owner')).toBe(false);
  });

  it('agrees with the ordering for all 25 pairs', () => {
    const pairs: { held: UserRole; required: UserRole; expected: boolean }[] =
      [];

    USER_ROLES.forEach((held, heldIndex) => {
      USER_ROLES.forEach((required, requiredIndex) => {
        pairs.push({ held, required, expected: heldIndex >= requiredIndex });
      });
    });

    expect(pairs).toHaveLength(25);

    for (const { held, required, expected } of pairs) {
      expect(
        roleAtLeast(held, required),
        `${held} should ${expected ? '' : 'NOT '}satisfy ${required}`,
      ).toBe(expected);
    }
  });

  it('refuses a role it does not recognise, even for the lowest bar', () => {
    /*
     * The trap this guards against: treating "customer" as the fallback
     * for an unparseable value, so an unknown role would clear every
     * customer-level check. An unrankable value is a value we cannot
     * reason about, and the safe answer is always no.
     */
    expect(roleAtLeast('superuser', 'customer')).toBe(false);
    expect(roleAtLeast(undefined, 'customer')).toBe(false);
    expect(roleAtLeast(null, 'customer')).toBe(false);
  });
});

describe('canUseAdminPanel', () => {
  it('starts at support', () => {
    expect(ADMIN_PANEL_MIN_ROLE).toBe('support');
  });

  it('keeps customers out', () => {
    expect(canUseAdminPanel('customer')).toBe(false);
  });

  it.each(['support', 'editor', 'admin', 'owner'] as const)(
    'lets %s in',
    (role) => {
      expect(canUseAdminPanel(role)).toBe(true);
    },
  );

  it('keeps out anything it does not recognise', () => {
    expect(canUseAdminPanel('administrator')).toBe(false);
    expect(canUseAdminPanel(undefined)).toBe(false);
  });
});
