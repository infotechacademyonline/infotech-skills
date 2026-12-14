/**
 * members/page.test.tsx
 * Does the lookup page guard itself, and does it only look people up
 * when asked?
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const lookup = vi.fn();
const countOwners = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));
vi.mock('@/features/admin/server', () => ({
  members: () => ({
    lookup: (email: string) => lookup(email),
    countOwners: () => countOwners(),
  }),
}));
/* Mocked for the same reason MemberActions is: it is a Client Component
   whose import chain reaches the real actions file, and through it the
   environment, which a DOM test has none of. */
vi.mock('@/features/admin/role-control', () => ({
  RoleControl: ({
    currentRole,
    choices,
    reasonIfNone,
  }: {
    currentRole: string;
    choices: readonly string[];
    reasonIfNone: string | null;
  }) => (
    <div>
      role {currentRole} offers [{choices.join(',')}]
      {choices.length === 0 ? ` because ${reasonIfNone}` : ''}
    </div>
  ),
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
  countOwners.mockResolvedValue(2);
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

  it('counts owners only when somebody is on screen', async () => {
    render(await MembersPage({ searchParams: Promise.resolve({}) }));

    /* An empty page is not a reason to go and count anything. */
    expect(countOwners).not.toHaveBeenCalled();
  });

  it('offers support no role changes at all', async () => {
    /* The signed-in staff member is support by default in these tests,
       and support cannot hand out access - that is not remediation. */
    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    );

    expect(screen.getByText(/offers \[\]/)).toBeTruthy();
  });

  it('offers an owner the roles the policy allows', async () => {
    requireStaff.mockResolvedValue({
      id: 'staff-owner',
      email: 'o@t.test',
      role: 'owner',
    });

    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    );

    const node = screen.getByText(/offers \[/);
    expect(node.textContent).toMatch(/owner/);
    /* Never the role they already hold. */
    expect(node.textContent).not.toMatch(/\[customer|,customer/);
  });

  it('offers nothing on the last owner, and says why', async () => {
    requireStaff.mockResolvedValue({
      id: 'staff-owner',
      email: 'o@t.test',
      role: 'owner',
    });
    lookup.mockResolvedValue({ ...MEMBER, role: 'owner' });
    countOwners.mockResolvedValue(1);

    render(
      await MembersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    );

    expect(screen.getByText(/only owner/)).toBeTruthy();
  });
});
