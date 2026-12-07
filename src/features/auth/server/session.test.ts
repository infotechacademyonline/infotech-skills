/**
 * session.test.ts
 * Tests for the guards that stand in front of every protected page.
 * Run by: `pnpm test` (node project).
 *
 * Everything this file touches is mocked: the request headers, the auth
 * instance, and Next's redirect and notFound. That is unusual for this
 * codebase — the catalogue is tested against a real Postgres — and it is
 * the right call here for a specific reason. The question is not "does
 * Better Auth read a cookie correctly", which is its own job and its own
 * test suite. The question is what OUR four lines do with the answer:
 * where an unauthenticated visitor is sent, what happens to a role we do
 * not recognise, and whether a signed-in customer gets a 403 or a 404.
 *
 * Those are decisions, they are the whole content of this module, and a
 * real session would not make them any more true.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Vitest hoists vi.mock above the imports, so these stand-ins are in place
 * before the module under test is loaded.
 */
const getSession = vi.fn();
vi.mock('./auth', () => ({ getAuth: () => ({ api: { getSession } }) }));

const headersMock = vi.fn(async () => new Headers());
vi.mock('next/headers', () => ({ headers: () => headersMock() }));

/*
 * redirect() and notFound() work by THROWING. Next catches the thrown
 * value upstream and turns it into a response, which is what makes
 * `redirect()` stop execution without the caller writing a `return`.
 *
 * The mocks throw too, so the tests exercise the same control flow the
 * real thing does. A mock that returned undefined would let execution
 * carry on past a guard — and a test suite in which the guard does not
 * stop anything is exactly the suite that would miss a missing `return`.
 */
class RedirectError extends Error {
  constructor(readonly to: string) {
    super(`REDIRECT:${to}`);
  }
}
class NotFoundError extends Error {}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new RedirectError(to);
  },
  notFound: () => {
    throw new NotFoundError('NOT_FOUND');
  },
}));

const { getCurrentUser, requireRole, requireUser } = await import('./session');

/** A session as Better Auth hands it back. */
function sessionFor(overrides: Record<string, unknown> = {}) {
  return {
    session: { id: 'sess_1' },
    user: {
      id: 'user_1',
      email: 'ada@example.test',
      name: '',
      emailVerified: true,
      image: null,
      role: 'customer',
      ...overrides,
    },
  };
}

beforeEach(() => {
  getSession.mockReset();
  headersMock.mockClear();
});

describe('getCurrentUser', () => {
  it('is null when nobody is signed in', async () => {
    getSession.mockResolvedValue(null);
    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it('returns the fields the app uses, and no others', async () => {
    getSession.mockResolvedValue(sessionFor());

    const user = await getCurrentUser();

    expect(user).toEqual({
      id: 'user_1',
      email: 'ada@example.test',
      name: '',
      emailVerified: true,
      image: null,
      role: 'customer',
    });
  });

  it('passes the request headers through to the session lookup', async () => {
    /*
     * The one thing that cannot be mocked away: without the headers there
     * is no cookie, and getSession would answer "nobody" for every request
     * — a site where no one can ever be signed in.
     */
    getSession.mockResolvedValue(sessionFor());
    await getCurrentUser();

    expect(headersMock).toHaveBeenCalledTimes(1);
    expect(getSession).toHaveBeenCalledWith({
      headers: expect.any(Headers),
      query: { disableCookieCache: true },
    });
  });

  it('never answers from the cookie cache', async () => {
    /*
     * Its own test, because this is a security property rather than a
     * detail of the call above, and it was learned the hard way.
     *
     * Better Auth keeps a signed five-minute copy of the session in a
     * second cookie so that reading one usually costs no query. That copy
     * cannot be forged — but it cannot be REVOKED either, because deleting
     * the session row does not reach into somebody's browser. An
     * end-to-end test signed two browsers into one account, reset the
     * password in the first, and watched the second carry on being served
     * the account page.
     *
     * A password reset is usually done BECAUSE somebody else has the
     * password, so those five minutes belong to exactly the person it is
     * meant to lock out. `disableCookieCache` is what closes them, and it
     * is one word that can be deleted without anything visibly breaking —
     * which is precisely why it is pinned here.
     */
    getSession.mockResolvedValue(sessionFor());
    await getCurrentUser();

    const call = getSession.mock.calls[0]?.[0] as {
      query?: { disableCookieCache?: boolean };
    };

    expect(call.query?.disableCookieCache).toBe(true);
  });

  it('turns a missing image into null rather than undefined', async () => {
    getSession.mockResolvedValue(sessionFor({ image: undefined }));
    const user = await getCurrentUser();
    expect(user?.image).toBeNull();
  });

  it('downgrades a role it does not recognise to customer', async () => {
    /*
     * The fail-safe direction. If a role string ever arrives that this
     * build does not know about — an older container after a migration
     * added one, say — it must become the LEAST privileged role, not be
     * passed through and compared later.
     */
    getSession.mockResolvedValue(sessionFor({ role: 'superuser' }));
    const user = await getCurrentUser();
    expect(user?.role).toBe('customer');
  });

  it('keeps a role it does recognise', async () => {
    getSession.mockResolvedValue(sessionFor({ role: 'admin' }));
    const user = await getCurrentUser();
    expect(user?.role).toBe('admin');
  });
});

describe('requireUser', () => {
  it('returns the user when there is one', async () => {
    getSession.mockResolvedValue(sessionFor());
    const user = await requireUser();
    expect(user.email).toBe('ada@example.test');
  });

  it('sends an anonymous visitor to sign in', async () => {
    getSession.mockResolvedValue(null);
    await expect(requireUser()).rejects.toThrow('REDIRECT:/sign-in');
  });

  it('remembers where the visitor was going', async () => {
    getSession.mockResolvedValue(null);
    await expect(requireUser('/account')).rejects.toThrow(
      'REDIRECT:/sign-in?returnTo=%2Faccount',
    );
  });
});

describe('requireRole', () => {
  it('lets through a role that meets the bar', async () => {
    getSession.mockResolvedValue(sessionFor({ role: 'admin' }));
    const user = await requireRole('support');
    expect(user.role).toBe('admin');
  });

  it('lets through a role that is exactly the bar', async () => {
    getSession.mockResolvedValue(sessionFor({ role: 'support' }));
    await expect(requireRole('support')).resolves.toBeTruthy();
  });

  it('gives a signed-in customer a 404, not a 403', async () => {
    /*
     * Deliberate, and the kind of thing that gets "fixed" by someone
     * making the error friendlier. A 403 confirms the page exists. Running
     * a URL list against the site would then map the entire admin panel
     * from a customer account.
     */
    getSession.mockResolvedValue(sessionFor({ role: 'customer' }));
    await expect(requireRole('admin')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('sends an anonymous visitor to sign in rather than showing a 404', async () => {
    /*
     * The two failures are different on purpose: someone not signed in may
     * well be allowed, they just have not proved it yet. Showing them a
     * 404 would be a dead end.
     */
    getSession.mockResolvedValue(null);
    await expect(requireRole('admin')).rejects.toBeInstanceOf(RedirectError);
  });

  it('refuses an unrecognised role for every bar above customer', async () => {
    getSession.mockResolvedValue(sessionFor({ role: 'superuser' }));
    await expect(requireRole('support')).rejects.toBeInstanceOf(NotFoundError);
  });
});
