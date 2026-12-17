/**
 * orders/page.test.tsx
 * Who sees the refund button, and on which orders.
 *
 * Worth saying plainly: these assertions are about what is DRAWN. The
 * control is `requireAdmin` inside the action, which is tested
 * separately. A hidden button stops an honest mistake, not an attacker.
 *
 * The page was rebuilt to the supplied design - the refund moved into a
 * panel that opens beside the list - so the assertions follow the
 * behaviour rather than the old markup. What has not changed, and must
 * not, is that support staff are TOLD why they cannot refund instead of
 * being shown a blank space.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const readOrders = vi.fn();
const readOrderDetail = vi.fn();
const readOrderSummary = vi.fn();
const readOrderViewCounts = vi.fn();

vi.mock('@/features/admin/server/guard', () => ({
  requireStaff: () => requireStaff(),
}));
vi.mock('@/db', () => ({ getDb: () => ({}) }));
/* The panel is a client component importing the server actions, and
   that module reaches the database config on import. */
vi.mock('@/features/admin/actions', () => ({ refundOrderAction: vi.fn() }));
vi.mock('@/features/admin/server/order-board', () => ({
  readOrders: (...args: unknown[]) => readOrders(...args),
  readOrderDetail: (...args: unknown[]) => readOrderDetail(...args),
  readOrderSummary: (...args: unknown[]) => readOrderSummary(...args),
  readOrderViewCounts: (...args: unknown[]) => readOrderViewCounts(...args),
}));

import OrdersPage from './page';

const ROW = {
  id: 'order-1',
  number: 10486,
  customerName: 'Marcus Reed',
  email: 'buyer@example.test',
  productTitle: 'IT Job Ready Workbook',
  itemCount: 1,
  status: 'paid' as const,
  totalCents: 4900,
  currency: 'USD',
  createdAt: new Date('2026-12-01T10:00:00Z'),
};

const DETAIL = {
  ...ROW,
  lines: [
    { title: 'IT Job Ready Workbook', quantity: 1, unitAmountCents: 4900 },
  ],
  subtotalCents: 4900,
  downloadsUsed: 1,
  downloadLimit: 5,
  hasAccess: true,
};

function asRole(role: string) {
  requireStaff.mockResolvedValue({ id: 'staff-1', email: 's@t.test', role });
}

function open(params: Record<string, string> = {}) {
  return OrdersPage({ searchParams: Promise.resolve(params) });
}

beforeEach(() => {
  vi.clearAllMocks();
  asRole('admin');
  readOrders.mockResolvedValue({ rows: [ROW], total: 1 });
  readOrderDetail.mockResolvedValue(DETAIL);
  readOrderSummary.mockResolvedValue({
    grossCents: 4900,
    refundedCents: 0,
    paid: 1,
    failed: 0,
    refunded: 0,
    free: 0,
    total: 1,
  });
  readOrderViewCounts.mockResolvedValue({
    all: 1,
    paid: 1,
    failed: 0,
    free: 0,
    refunded: 0,
  });
});

describe('the orders page', () => {
  it('checks the role itself', async () => {
    render(await open());

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('reads no orders when the guard refuses', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(open()).rejects.toThrow();
    expect(readOrders).not.toHaveBeenCalled();
  });

  it('shows an admin the refund button on a paid order', async () => {
    render(await open({ order: '10486' }));

    expect(
      screen.getByRole('button', { name: /Refund \$49\.00/ }),
    ).toBeTruthy();
  });

  it('shows support why there is no button, rather than nothing', async () => {
    asRole('support');

    render(await open({ order: '10486' }));

    expect(screen.queryByRole('button', { name: /Refund/ })).toBeNull();
    expect(screen.getByText(/needs the admin role/i)).toBeTruthy();
  });

  it('offers no refund on an order that was never paid', async () => {
    readOrderDetail.mockResolvedValue({ ...DETAIL, status: 'refunded' });

    render(await open({ order: '10486' }));

    expect(screen.queryByRole('button', { name: /Refund/ })).toBeNull();
    /* Nor the explanation: there is nothing here to refund, so telling
       an admin about roles would be answering a question nobody asked. */
    expect(screen.queryByText(/needs the admin role/i)).toBeNull();
  });

  it('offers no refund on a free order', async () => {
    readOrderDetail.mockResolvedValue({ ...DETAIL, totalCents: 0 });

    render(await open({ order: '10486' }));

    /* Refunding nothing moves no money and still revokes access, which
       is a support call waiting to happen. */
    expect(screen.queryByRole('button', { name: /Refund/ })).toBeNull();
  });

  it('shows the amount as money, not as cents', async () => {
    render(await open());

    /* 4900 on a refund button is how somebody returns forty-nine
       hundred dollars. */
    expect(screen.getAllByText(/\$49\.00/).length).toBeGreaterThan(0);
  });

  it('reads nothing for a panel nobody opened', async () => {
    render(await open());

    expect(readOrderDetail).not.toHaveBeenCalled();
  });

  it('passes the search term and the view down to the query', async () => {
    render(await open({ view: 'failed', q: 'buyer@example.test' }));

    expect(readOrders).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ view: 'failed', query: 'buyer@example.test' }),
    );
  });

  it('asks for a bounded page', async () => {
    render(await open());

    const [, input] = readOrders.mock.calls[0] as [unknown, { limit: number }];
    /* This table only grows. A page that asks for everything is asking
       for every order the shop has ever taken. */
    expect(input.limit).toBeLessThanOrEqual(50);
  });

  it('says how many orders the filter actually matched', async () => {
    readOrders.mockResolvedValue({ rows: [ROW], total: 73 });

    render(await open());

    /* The count is of the whole filtered set, not of this page: it is
       how somebody decides whether to keep paging. */
    expect(screen.getByText(/1 of 73 orders shown/)).toBeTruthy();
  });
});
