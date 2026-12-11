/**
 * members/page.test.tsx
 * Does the lookup page guard itself, and does it only look people up
 * when asked?
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const lookup = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));
vi.mock('@/features/admin/server', () => ({
  members: () => ({ lookup: (email: string) => lookup(email) }),
}));
vi.mock('@/features/admin/member-actions', () => ({
  MemberActions: ({ email }: { email: string }) => (
    <div>actions for {email}</div>
  ),
}));

import MembersPage from './page';

const MEMBER = {
  id: 'member-1',
  email: 'buyer@example.test',
  name: 'A Buyer',
  role: 'customer',
  emailVerified: true,
  createdAt: new Date('2026-06-01T00:00:00Z'),
  entitlements: [
    {
      id: 'ent-1',
      productId: 'prod-1',
      productSlug: 'trace-incident-investigation',
      productTitle: 'Trace an Incident',
      access: 'download',
      source: 'purchase',
      endsAt: null,
      createdAt: new Date('2026-06-02T00:00:00Z'),
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue({
    id: 'staff-1',
    email: 's@t.test',
    role: 'support',
  });
  lookup.mockResolvedValue(MEMBER);
});

describe('the member lookup page', () => {
  it('checks the role itself', async () => {
    render(await MembersPage({ searchParams: Promise.resolve({}) }));

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('looks nobody up before the guard has passed', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(
      MembersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    ).rejects.toThrow();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('looks nobody up until an address is given', async () => {
    render(await MembersPage({ searchParams: Promise.resolve({}) }));

    /* Opening the page is not a search. A lookup that runs on arrival
       would read a customer's record because somebody clicked a nav
       link. */
    expect(lookup).not.toHaveBeenCalled();
  });

  it('shows what the member owns', async () => {
    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    );

    expect(screen.getByText('Trace an Incident')).toBeTruthy();
    expect(screen.getByText(/download · purchase/)).toBeTruthy();
  });

  it('says plainly when there is no such account', async () => {
    lookup.mockResolvedValue(null);

    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: 'nobody@example.test' }),
      }),
    );

    expect(screen.getByText('No account found')).toBeTruthy();
  });

  it('flags an unverified email, which is often the real problem', async () => {
    lookup.mockResolvedValue({ ...MEMBER, emailVerified: false });

    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    );

    expect(screen.getByText(/email NOT verified/)).toBeTruthy();
  });

  it('hands the forms the address it looked up, not the one typed', async () => {
    lookup.mockResolvedValue({ ...MEMBER, email: 'canonical@example.test' });

    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: '  Canonical@Example.test ' }),
      }),
    );

    /* Granting to whatever was typed is how a workbook reaches the
       wrong person while the right person's record is on screen. */
    expect(screen.getByText('actions for canonical@example.test')).toBeTruthy();
  });
});
