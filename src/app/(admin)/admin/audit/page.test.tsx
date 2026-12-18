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
 *
 * The page was rebuilt to the supplied design and now pages with an
 * offset and a total rather than a "there is more" flag, so the
 * assertions follow the behaviour. The two that have not moved, and
 * must not, are the guard and the fact that a deleted account still has
 * a name against its entries.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const search = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));

vi.mock('@/features/audit/server', () => ({
  audit: () => ({ search: (input: unknown) => search(input) }),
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

function open(params: Record<string, string> = {}) {
  return AuditLogPage({ searchParams: Promise.resolve(params) });
}

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue({
    id: 'user-1',
    email: 'editor@infotechskills.test',
    role: 'editor',
  });
  search.mockResolvedValue({ events: [anEvent()], total: 1 });
});

describe('the audit log screen', () => {
  it('checks the role itself, not only in the layout', async () => {
    render(await open());

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('does not read the log when the guard refuses', async () => {
    /* requireStaff throws - notFound() and redirect() both do - and the
       page must not have fetched anything before that point. */
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(open()).rejects.toThrow();
    expect(search).not.toHaveBeenCalled();
  });

  it('shows what happened, to what, and who did it', async () => {
    render(await open());

    expect(
      screen.getByText('Published 2.0 of trace-incident-investigation'),
    ).toBeTruthy();
    expect(screen.getAllByText(/version\.published/).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/editor@infotechskills\.test/).length,
    ).toBeGreaterThan(0);
  });

  it('still names the person after their account is deleted', async () => {
    search.mockResolvedValue({
      events: [anEvent({ actorId: null })],
      total: 1,
    });

    render(await open());

    /* The whole reason the email is copied onto the row rather than
       joined: the record has to survive the person. */
    expect(screen.getByText(/account since deleted/)).toBeTruthy();
    expect(
      screen.getAllByText(/editor@infotechskills\.test/).length,
    ).toBeGreaterThan(0);
  });

  it('says plainly that there is nothing yet, rather than showing a blank', async () => {
    search.mockResolvedValue({ events: [], total: 0 });

    render(await open());

    expect(screen.getByText('Nothing recorded yet')).toBeTruthy();
  });

  it('admits when it is only showing part of the log', async () => {
    search.mockResolvedValue({ events: [anEvent()], total: 400 });

    render(await open());

    /* A list that silently stops invites someone to conclude an action
       was never recorded. */
    expect(screen.getByText(/1 of 400 entries shown/)).toBeTruthy();
  });

  it('asks for a bounded page', async () => {
    render(await open());

    const [input] = search.mock.calls[0] as [{ limit: number }];
    expect(input.limit).toBeLessThanOrEqual(50);
  });

  it('passes the chosen category and search term down', async () => {
    render(await open({ kind: 'payments', q: 'ISK-10486' }));

    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'payments', query: 'ISK-10486' }),
    );
  });

  it('ignores a category somebody typed into the URL', async () => {
    render(await open({ kind: 'not-a-real-category' }));

    /* Passed through, this would reach a lookup table that does not
       hold it, and the page would filter by undefined - which quietly
       shows everything while the pills claim otherwise. */
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'everything' }),
    );
  });

  it('shows the before and after values when an entry records them', async () => {
    search.mockResolvedValue({
      events: [
        anEvent({
          details: { download_limit: { from: 3, to: 5 } },
        }),
      ],
      total: 1,
    });

    render(await open({ entry: 'audit-1' }));

    expect(screen.getByText('download_limit')).toBeTruthy();
    expect(screen.getByText('− 3')).toBeTruthy();
    expect(screen.getByText('+ 5')).toBeTruthy();
  });

  it('does not invent a diff for an entry that recorded none', async () => {
    render(await open({ entry: 'audit-1' }));

    expect(
      screen.getByText(/recorded no before-and-after values/),
    ).toBeTruthy();
  });
});
