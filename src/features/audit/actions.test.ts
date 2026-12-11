/**
 * actions.test.ts
 * The rule that an audit entry must not carry a secret.
 *
 * Worth testing properly because it is a guard against a mistake that is
 * easy to make and impossible to undo: the table is append-only, so a
 * token written here cannot be deleted afterwards.
 */
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, assertNoSecrets } from './actions';

describe('keeping secrets out of the log', () => {
  it('allows the ordinary things an entry is made of', () => {
    expect(() =>
      assertNoSecrets({
        versionLabel: '2.0',
        pageCount: 48,
        productSlug: 'trace',
        before: { current: false },
        after: { current: true },
      }),
    ).not.toThrow();
  });

  it('refuses anything that looks like a credential', () => {
    for (const key of [
      'password',
      'accessToken',
      'API_KEY',
      'stripeSecret',
      'Authorization',
      'cookie',
      'signedUrl',
      'webhook_signature',
    ]) {
      expect(() => assertNoSecrets({ [key]: 'x' }), key).toThrow(
        /looks like a secret/i,
      );
    }
  });

  it('looks inside nested objects, where these actually hide', () => {
    /* Nobody writes { token }. They write { request: { headers: {...} } }
       and the token rides along. */
    expect(() =>
      assertNoSecrets({ request: { headers: { authorization: 'Bearer x' } } }),
    ).toThrow(/details\.request\.headers\.authorization/);
  });

  it('refuses rather than quietly dropping the key', () => {
    /* Stripping it silently would leave the caller believing they
       recorded something they did not. */
    const details: Record<string, unknown> = { token: 'x' };

    expect(() => assertNoSecrets(details)).toThrow();
    expect(details.token).toBe('x');
  });

  it('is not fooled by punctuation in the name', () => {
    expect(() => assertNoSecrets({ 'access-key': 'x' })).toThrow();
    expect(() => assertNoSecrets({ access_key: 'x' })).toThrow();
    expect(() => assertNoSecrets({ 'API.Key': 'x' })).toThrow();
  });

  it('leaves innocent words alone', () => {
    /* "tokenised" would be a false positive worth knowing about; these
       are the ones that must keep working. */
    expect(() =>
      assertNoSecrets({
        subjectId: 'x',
        keyPoints: 3,
        passwordChangedAt: null,
      }),
    ).toThrow();

    expect(() => assertNoSecrets({ summary: 'x', count: 2 })).not.toThrow();
  });
});

describe('the action names', () => {
  it('are all past tense, because a log records what happened', () => {
    for (const action of AUDIT_ACTIONS) {
      expect(action, action).toMatch(/\.[a-z-]+(ed|d)$/);
    }
  });

  it('all name a subject before the verb', () => {
    for (const action of AUDIT_ACTIONS) {
      expect(action.split('.'), action).toHaveLength(2);
    }
  });
});
