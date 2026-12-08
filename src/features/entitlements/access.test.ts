/**
 * access.test.ts
 * The access ranking, which is the only piece of paywall logic that needs no
 * database — and therefore the piece worth testing exhaustively.
 */
import { describe, expect, it } from 'vitest';
import {
  accessAtLeast,
  ENTITLEMENT_ACCESS,
  isEntitlementAccess,
} from './access';

describe('isEntitlementAccess', () => {
  it.each(ENTITLEMENT_ACCESS)('accepts %s', (level) => {
    expect(isEntitlementAccess(level)).toBe(true);
  });

  it.each([
    'Download',
    'DOWNLOAD',
    'read-online',
    'readonline',
    'print',
    '',
    ' download',
  ])('rejects %o', (value) => {
    expect(isEntitlementAccess(value)).toBe(false);
  });

  it.each([null, undefined, 0, 1, true, {}, [], () => {}])(
    'rejects the non-string %o',
    (value) => {
      expect(isEntitlementAccess(value)).toBe(false);
    },
  );

  /*
   * The prototype-chain trap, caught the hard way once already in
   * features/auth/roles.ts. `'toString' in RANK` is true, so an `in` check
   * here would call toString a valid access level.
   */
  it.each(['toString', 'constructor', 'hasOwnProperty', '__proto__'])(
    'rejects the inherited property %o',
    (value) => {
      expect(isEntitlementAccess(value)).toBe(false);
    },
  );
});

describe('accessAtLeast', () => {
  it('lets a downloader read online — download outranks it', () => {
    expect(accessAtLeast('download', 'read_online')).toBe(true);
  });

  it('does NOT let a reader download — this is the whole paywall', () => {
    expect(accessAtLeast('read_online', 'download')).toBe(false);
  });

  it.each(ENTITLEMENT_ACCESS)('satisfies %s with itself', (level) => {
    expect(accessAtLeast(level, level)).toBe(true);
  });

  /*
   * Argument order is the easiest thing to get backwards here, and getting
   * it backwards hands members the files. This test fails if the parameters
   * are ever swapped.
   */
  it('is not symmetric', () => {
    expect(accessAtLeast('download', 'read_online')).toBe(true);
    expect(accessAtLeast('read_online', 'download')).toBe(false);
  });

  it.each([null, undefined, 'print', '', 0, {}])(
    'refuses when the HELD level is %o',
    (held) => {
      expect(accessAtLeast(held, 'read_online')).toBe(false);
    },
  );

  /*
   * An unknown REQUIRED level must also be refused. The tempting bug is to
   * treat "nothing matched" as success — which would open every future
   * access level to everybody the moment it is added to the database but
   * not yet to this file.
   */
  it.each([null, undefined, 'print', '', 0, {}])(
    'refuses when the REQUIRED level is %o',
    (required) => {
      expect(accessAtLeast('download', required)).toBe(false);
    },
  );
});
