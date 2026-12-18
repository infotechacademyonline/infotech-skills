/**
 * users/page.test.tsx
 * The people screen: does it guard itself, and does it show everybody?
 *
 * The default view is the assertion that matters. This page used to
 * open on "Customers", which quietly left staff out of the first list
 * anybody saw - so looking up a colleague's account returned nothing
 * and the page gave no hint that a filter was doing it. "All users"
 * now means all users, and this is what holds it there.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const readPeople = vi.fn();
const readPeopleCounts = vi.fn();
const readPerson = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));

vi.mock('@/db', () => ({ getDb: () => ({}) }));

vi.mock('@/features/admin/server/people-board', () => ({
  readPeople: (_db: unknown, input: unknown) => readPeople(input),
  readPeopleCounts: () => readPeopleCounts(),
  readPerson: (_db: unknown, id: string) => readPerson(id),
}));

/* The panel is a client component and reaches the server actions, which
   reach the database and fail environment validation under jsdom. */
vi.mock('@/features/admin/actions', () => ({
  setMemberRoleAction: vi.fn(),
  grantEntitlementAction: vi.fn(),
}));

import UsersPage from './page';

function aPerson(overrides: Record<string, unknown> = {}) {
  return {
    id: 'person-1',
    name: 'Ada Lovelace',
    email: 'ada@example.test',
    role: 'customer',
    emailVerified: true,
    createdAt: new Date('2026-12-11T12:00:00Z'),
    spentCents: 2900,
    ownedCount: 1,
    access: 'buyer',
    ...overrides,
  };
}

function open(params: Record<string, string> = {}) {
  return UsersPage({ searchParams: Promise.resolve(params) });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue({
    id: 'staff-1',
    name: 'Dash Owner',
    email: 'owner@infotechskills.test',
    role: 'owner',
  });
  readPeopleCounts.mockResolvedValue({ all: 641, staff: 2 });
  readPeople.mockResolvedValue({ rows: [aPerson()], total: 1 });
  readPerson.mockResolvedValue(null);
});

describe('the users screen', () => {
  it('checks the role itself, not only in the layout', async () => {
    render(await open());

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('does not read anybody when the guard refuses', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(open()).rejects.toThrow();
    expect(readPeople).not.toHaveBeenCalled();
  });

  it('opens on everybody, staff included', async () => {
    render(await open());

    /*
     * The whole point. A default that silently excludes staff makes
     * "that person is not in the system" a thing the page says when it
     * means "not in this tab".
     */
    expect(readPeople).toHaveBeenCalledWith(
      expect.objectContaining({ view: 'all' }),
    );
  });

  it('offers only the two views that earn their place', async () => {
    render(await open());

    expect(screen.getByText('All users')).toBeTruthy();
    expect(screen.getByText('Staff & roles')).toBeTruthy();
    /* Buyers and Members were slices of the same list that the access
       column already tells you, at the cost of hiding most of it. */
    expect(screen.queryByText('Buyers')).toBeNull();
    expect(screen.queryByText('Members')).toBeNull();
  });

  it('ignores a view somebody typed into the URL', async () => {
    render(await open({ view: 'buyers' }));

    expect(readPeople).toHaveBeenCalledWith(
      expect.objectContaining({ view: 'all' }),
    );
  });

  it('passes the search term down', async () => {
    render(await open({ q: 'ada@' }));

    expect(readPeople).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'ada@' }),
    );
  });

  it('offers a way out of a search', async () => {
    render(await open({ q: 'ada@' }));

    /* Without this the only route back to the full list is editing the
       address bar, and a list that cannot be un-filtered reads as a
       list that lost people. */
    expect(screen.getByText('Clear')).toBeTruthy();
  });

  it('shows no Clear when nothing is being searched for', async () => {
    render(await open());

    expect(screen.queryByText('Clear')).toBeNull();
  });

  it('prints the address once when the account has no name', async () => {
    readPeople.mockResolvedValue({
      rows: [aPerson({ name: null })],
      total: 1,
    });

    render(await open());

    /* Better Auth leaves name empty constantly, so without this the
       row shows the same address twice and is twice as tall. */
    expect(screen.getAllByText('ada@example.test')).toHaveLength(1);
  });

  it('shows both lines when the name adds something', async () => {
    render(await open());

    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('ada@example.test')).toBeTruthy();
  });

  it('counts people, not rows, so a long list says so', async () => {
    readPeople.mockResolvedValue({ rows: [aPerson()], total: 641 });

    render(await open());

    expect(screen.getByText(/1 of 641 people shown/)).toBeTruthy();
  });

  it('says person, not people, for a single match', async () => {
    render(await open());

    expect(screen.getByText('All 1 person')).toBeTruthy();
  });

  it('says plainly when a search matches nobody', async () => {
    readPeople.mockResolvedValue({ rows: [], total: 0 });

    render(await open({ q: 'nobody' }));

    expect(screen.getByText(/Nobody matches/)).toBeTruthy();
  });
});
