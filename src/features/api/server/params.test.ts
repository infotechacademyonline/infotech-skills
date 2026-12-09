import { describe, expect, it } from 'vitest';
import { isUuid } from './params';

describe('isUuid', () => {
  it('accepts a UUIDv7, which is what this project mints', () => {
    expect(isUuid('01937d4e-8b2a-7000-8000-abcdef123456')).toBe(true);
  });

  it('accepts other versions, so changing id schemes does not 404', () => {
    expect(isUuid('f47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe(true);
  });

  it('rejects what would make Postgres throw', () => {
    /*
     * Each of these reached a `uuid` column as a malformed literal and
     * produced a 500 before this guard existed.
     */
    for (const bad of [
      'not-a-uuid',
      '',
      '123',
      '../../etc/passwd',
      "1' or '1'='1",
      '01937d4e-8b2a-7000-8000-abcdef12345',
    ]) {
      expect(isUuid(bad), bad).toBe(false);
    }
  });
});
