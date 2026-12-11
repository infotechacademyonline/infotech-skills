/**
 * orders/page.test.tsx
 * Who sees the refund button, and on which orders.
 *
 * Worth saying plainly: these assertions are about what is DRAWN. The
 * control is `requireAdmin` inside the action, which is tested
 * separately. A hidden button stops an honest mistake, not an attacker.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const list = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));
vi.mock('@/features/admin/server', () => ({
  adminOrders: () => ({ list: (input: unknown) => list(input) }),
}));
vi.mock('@/features/admin/refund-form', () => ({
  RefundForm: ({ orderId }: { orderId: string }) => (
    <div>refund form for {orderId}</div>
  ),
}));

import OrdersPage from './page';

const ORDER = {
  id: 'order-1',
  email: 'buyer@example.test',
  status: 'paid' as const,
  totalCents: 4900,
  currency: 'USD',
  createdAt: new Date('2026-12-01T10:00:00Z'),
};

function asRole(role: string) {
  requireStaff.mockResolvedValue({ id: 'staff-1', email: 's@t.test', role });
}

beforeEach(() => {
  vi.clearAllMocks();
  asRole('admin');
  list.mockResolvedValue({ orders: [ORDER], more: false });
});

describe('the orders page', () => {
  it('checks the role itself', async () => {
    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('reads no orders when the guard refuses', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(
      OrdersPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows an admin the refund form on a paid order', async () => {
    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByText('refund form for order-1')).toBeTruthy();
  });

  it('shows support why there is no button, rather than nothing', async () => {
    asRole('support');

    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    expect(screen.queryByText('refund form for order-1')).toBeNull();
    expect(screen.getByText(/needs the admin role/i)).toBeTruthy();
  });

  it('offers no refund on an order that was never paid', async () => {
    list.mockResolvedValue({
      orders: [{ ...ORDER, status: 'refunded' as const }],
      more: false,
    });

    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    expect(screen.queryByText('refund form for order-1')).toBeNull();
    expect(screen.queryByText(/needs the admin role/i)).toBeNull();
  });

  it('shows the amount as money, not as cents', async () => {
    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    /* 4900 on a refund button is how somebody returns forty-nine
       hundred dollars. */
    expect(screen.getByText(/\$49\.00/)).toBeTruthy();
  });

  it('passes a filter through when one is given', async () => {
    render(
      await OrdersPage({
        searchParams: Promise.resolve({ email: 'buyer@example.test' }),
      }),
    );

    expect(list).toHaveBeenCalledWith({
      limit: 50,
      email: 'buyer@example.test',
    });
  });

  it('asks for a bounded page', async () => {
    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    expect(list).toHaveBeenCalledWith({ limit: 50 });
  });

  it('admits when the list is truncated', async () => {
    list.mockResolvedValue({ orders: [ORDER], more: true });

    render(await OrdersPage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByText(/50 most recent/i)).toBeTruthy();
  });
});
