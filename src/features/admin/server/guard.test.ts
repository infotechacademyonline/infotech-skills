/**
 * guard.test.ts
 * The admin guard is deliberately tested in isolation: its contract is the
 * redirect/404 decision, not Better Auth's cookie parsing (covered by the
 * session tests).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CurrentUser } from '@/features/auth/server/session';

const getCurrentUser = vi.fn();

vi.mock('@/features/auth/server/session', () => ({
  getCurrentUser,
}));

class RedirectError extends Error {
  constructor(readonly to: string) {
    super(`REDIRECT:${to}`);
  }
}

class NotFoundError extends Error {
  constructor() {
    super('NOT_FOUND');
  }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new RedirectError(to);
  },
  notFound: () => {
    throw new NotFoundError();
  },
}));

const { requireAdmin, requireEditor, requireStaff } = await import('./guard');

function user(role: CurrentUser['role']): CurrentUser {
  return {
    id: `user-${role}`,
    email: `${role}@example.test`,
    name: role,
    emailVerified: true,
    image: null,
    role,
  };
}

beforeEach(() => {
  getCurrentUser.mockReset();
});

describe('requireStaff', () => {
  it('sends signed-out visitors to the staff sign-in page', async () => {
    getCurrentUser.mockResolvedValue(null);

    await expect(requireStaff()).rejects.toMatchObject({
      to: '/admin/sign-in?returnTo=%2Fadmin%2Fdashboard',
    });
  });

  it('allows support and higher roles into the panel', async () => {
    const staff = user('support');
    getCurrentUser.mockResolvedValue(staff);

    await expect(requireStaff()).resolves.toEqual(staff);
  });

  it('hides the panel from customers', async () => {
    getCurrentUser.mockResolvedValue(user('customer'));

    await expect(requireStaff()).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('requireAdmin', () => {
  it('allows admins and owners to perform money-moving actions', async () => {
    getCurrentUser.mockResolvedValue(user('admin'));
    await expect(requireAdmin()).resolves.toMatchObject({ role: 'admin' });

    getCurrentUser.mockResolvedValue(user('owner'));
    await expect(requireAdmin()).resolves.toMatchObject({ role: 'owner' });
  });

  it('hides money-moving actions from support staff', async () => {
    getCurrentUser.mockResolvedValue(user('support'));

    await expect(requireAdmin()).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('requireEditor', () => {
  it('allows editors and higher roles to change the catalogue', async () => {
    getCurrentUser.mockResolvedValue(user('editor'));

    await expect(requireEditor()).resolves.toMatchObject({ role: 'editor' });
  });

  it('hides catalogue mutations from support staff', async () => {
    getCurrentUser.mockResolvedValue(user('support'));

    await expect(requireEditor()).rejects.toBeInstanceOf(NotFoundError);
  });
});
