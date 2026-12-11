/**
 * audit/page.test.tsx
 * The first staff screen: does it guard itself, and does it tell the
 * truth about what it is showing?
 *
 * The guard test is the one that matters. Next's own guide warns that a
 * layout "does not control whether the rest of the route renders", so a
 * page that leans on the layout for authorisation is a page whose data
 * reaches the RSC payload of anybody who asks. This asserts the page
 * checks for itself.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const list = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));

vi.mock('@/features/audit/server', () => ({
  audit: () => ({ list: (input: unknown) => list(input) }),
}));

import AuditLogPage from './page';

function anEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'audit-1',
    actorId: 'user-1',
    actorEmail: 'editor@infotechskills.test',
    actorRole: 'editor',
    action: 'version.published',
    subjectType: 'version',
    subjectId: 'ver-1',
    summary: 'Published 2.0 of trace-incident-investigation',
    details: null,
    createdAt: new Date('2026-12-11T12:00:00Z'),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue({
    id: 'user-1',
    email: 'editor@infotechskills.test',
    role: 'editor',
  });
  list.mockResolvedValue({ events: [anEvent()], more: false });
});

describe('the audit log screen', () => {
  it('checks the role itself, not only in the layout', async () => {
    render(await AuditLogPage());

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('does not read the log when the guard refuses', async () => {
    /* requireStaff throws - notFound() and redirect() both do - and the
       page must not have fetched anything before that point. */
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(AuditLogPage()).rejects.toThrow();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows what happened, to what, and who did it', async () => {
    render(await AuditLogPage());

    expect(
      screen.getByText('Published 2.0 of trace-incident-investigation'),
    ).toBeTruthy();
    expect(screen.getByText(/version\.published/)).toBeTruthy();
    expect(screen.getByText(/editor@infotechskills\.test/)).toBeTruthy();
  });

  it('still names the person after their account is deleted', async () => {
    list.mockResolvedValue({
      events: [anEvent({ actorId: null })],
      more: false,
    });

    render(await AuditLogPage());

    /* The whole reason the email is copied onto the row rather than
       joined: the record has to survive the person. */
    expect(screen.getByText(/account since deleted/)).toBeTruthy();
    expect(screen.getByText(/editor@infotechskills\.test/)).toBeTruthy();
  });

  it('says plainly that there is nothing yet, rather than showing a blank', async () => {
    list.mockResolvedValue({ events: [], more: false });

    render(await AuditLogPage());

    expect(screen.getByText('Nothing recorded yet')).toBeTruthy();
  });

  it('admits when it is only showing the first page', async () => {
    list.mockResolvedValue({ events: [anEvent()], more: true });

    render(await AuditLogPage());

    /* A list that silently stops at 50 invites someone to conclude an
       action was never recorded. */
    expect(screen.getByText(/most recent 50/i)).toBeTruthy();
  });

  it('asks for a bounded page', async () => {
    render(await AuditLogPage());

    expect(list).toHaveBeenCalledWith({ limit: 50 });
  });
});
