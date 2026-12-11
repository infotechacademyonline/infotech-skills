/**
 * actions.test.ts
 * The two things staff can change, and what stops them.
 *
 * The guard test is the important one. A Server Action compiles to a
 * POST endpoint reachable by anyone who can craft the request - the
 * page that draws the button is not in the path - so if the action
 * does not check the role itself, nothing does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireStaff = vi.fn();
const requireAdmin = vi.fn();
const findOrder = vi.fn();
const stripeRefund = vi.fn();
const stripeConfigured = vi.fn();
const findByEmail = vi.fn();
const findBySlug = vi.fn();
const grant = vi.fn();
const revoke = vi.fn();
const record = vi.fn();
const auditList = vi.fn();
const revalidatePath = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (p: string) => revalidatePath(p),
}));
vi.mock('@/db', () => ({ getDb: () => ({}) }));
vi.mock('./server/guard', () => ({
  requireStaff: () => requireStaff(),
  requireAdmin: () => requireAdmin(),
}));
vi.mock('@/features/orders/server/orders.repository', () => ({
  createOrdersRepository: () => ({ findById: (id: string) => findOrder(id) }),
}));
vi.mock('@/features/checkout/server/stripe.gateway', () => ({
  createStripeGateway: () => ({ refund: (r: unknown) => stripeRefund(r) }),
}));
vi.mock('@/features/checkout/server/stripe', () => ({
  getStripe: () => ({}),
  stripeIsConfigured: () => stripeConfigured(),
}));
vi.mock('./server/members', () => ({
  createMembersRepository: () => ({
    findByEmail: (e: string) => findByEmail(e),
  }),
}));
vi.mock('@/features/downloads/server/products.lookup', () => ({
  createProductsForDownloads: () => ({
    findBySlug: (s: string) => findBySlug(s),
  }),
}));
vi.mock('@/features/entitlements/server/entitlements.repository', () => ({
  createEntitlementsRepository: () => ({}),
}));
vi.mock('@/features/entitlements/server/entitlements.service', () => ({
  createEntitlementsService: () => ({
    grant: (i: unknown) => grant(i),
    revoke: (u: string, p: string, a: string) => revoke(u, p, a),
  }),
}));
vi.mock('@/features/audit/server', () => ({
  audit: () => ({
    record: (e: unknown) => record(e),
    list: (i: unknown) => auditList(i),
  }),
}));

import {
  grantEntitlementAction,
  refundOrderAction,
  revokeEntitlementAction,
} from './actions';

const STAFF = {
  id: 'staff-1',
  email: 'support@infotechskills.test',
  role: 'support',
};
const MEMBER = { id: 'member-1', email: 'buyer@example.test', name: 'A Buyer' };
const PRODUCT = { id: 'prod-1', title: 'Trace an Incident' };

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
}

const PAID_ORDER = {
  id: 'order-1',
  email: 'buyer@example.test',
  status: 'paid',
  totalCents: 4900,
  currency: 'USD',
  stripePaymentIntentId: 'pi_1',
};

const REFUND = { orderId: 'order-1', reason: 'Duplicate purchase' };

const GOOD = {
  email: 'buyer@example.test',
  slug: 'trace-incident-investigation',
  access: 'download',
};

beforeEach(() => {
  vi.clearAllMocks();
  requireStaff.mockResolvedValue(STAFF);
  findByEmail.mockResolvedValue(MEMBER);
  findBySlug.mockResolvedValue(PRODUCT);
  grant.mockResolvedValue({ id: 'ent-1' });
  revoke.mockResolvedValue(1);
  record.mockResolvedValue({ id: 'audit-1' });
  auditList.mockResolvedValue({ events: [], more: false });
  requireAdmin.mockResolvedValue({ ...STAFF, role: 'admin' });
  stripeConfigured.mockReturnValue(true);
  findOrder.mockResolvedValue(PAID_ORDER);
  stripeRefund.mockResolvedValue({
    id: 're_1',
    amountCents: 4900,
    status: 'succeeded',
  });
});

describe('granting access by hand', () => {
  it('checks the role in the action, not just on the page', async () => {
    await grantEntitlementAction({}, form(GOOD));

    expect(requireStaff).toHaveBeenCalledTimes(1);
  });

  it('touches nothing when the guard refuses', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(grantEntitlementAction({}, form(GOOD))).rejects.toThrow();
    expect(grant).not.toHaveBeenCalled();
    expect(findByEmail).not.toHaveBeenCalled();
  });

  it('records it as a manual grant, never a purchase', async () => {
    await grantEntitlementAction({}, form(GOOD));

    /* A refund sweeps away the purchases it paid for. A goodwill copy
       labelled `purchase` quietly disappears weeks later. */
    expect(grant).toHaveBeenCalledWith({
      userId: 'member-1',
      productId: 'prod-1',
      access: 'download',
      source: 'manual',
    });
  });

  it('refuses to let staff grant themselves anything', async () => {
    findByEmail.mockResolvedValue({ ...MEMBER, id: STAFF.id });

    const result = await grantEntitlementAction({}, form(GOOD));

    expect(result.error).toMatch(/your own account/i);
    expect(grant).not.toHaveBeenCalled();
  });

  it('writes the audit entry after the grant, not before', async () => {
    const order: string[] = [];
    grant.mockImplementation(async () => {
      order.push('grant');
      return { id: 'ent-1' };
    });
    record.mockImplementation(async () => {
      order.push('audit');
      return { id: 'audit-1' };
    });

    await grantEntitlementAction({}, form(GOOD));

    /* An entry for something that then failed is a lie in a table
       nobody can correct. */
    expect(order).toEqual(['grant', 'audit']);
  });

  it('names the member and the workbook in the entry', async () => {
    await grantEntitlementAction({}, form(GOOD));

    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: 'entitlement.granted',
      actor: { id: 'staff-1', email: STAFF.email, role: 'support' },
      subject: { type: 'user', id: 'member-1' },
    });
  });

  it('refuses an access level it does not know', async () => {
    const result = await grantEntitlementAction(
      {},
      form({ ...GOOD, access: 'everything' }),
    );

    expect(result.error).toBeTruthy();
    expect(grant).not.toHaveBeenCalled();
  });

  it('says so when the account does not exist', async () => {
    findByEmail.mockResolvedValue(null);

    const result = await grantEntitlementAction({}, form(GOOD));

    expect(result.error).toMatch(/no account/i);
    expect(grant).not.toHaveBeenCalled();
  });

  it('says so when the workbook does not exist', async () => {
    findBySlug.mockResolvedValue(null);

    const result = await grantEntitlementAction({}, form(GOOD));

    expect(result.error).toMatch(/no workbook/i);
    expect(grant).not.toHaveBeenCalled();
  });
});

describe('revoking access', () => {
  it('checks the role itself too', async () => {
    requireStaff.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(revokeEntitlementAction({}, form(GOOD))).rejects.toThrow();
    expect(revoke).not.toHaveBeenCalled();
  });

  it('records nothing when no row actually moved', async () => {
    revoke.mockResolvedValue(0);

    const result = await revokeEntitlementAction({}, form(GOOD));

    /* Writing "revoked" when nothing changed puts a false entry in a
       table that cannot be corrected. Two people clicking the same
       button is the ordinary way this happens. */
    expect(result.error).toMatch(/did not have/i);
    expect(record).not.toHaveBeenCalled();
  });

  it('records the revoke when a row did move', async () => {
    await revokeEntitlementAction({}, form(GOOD));

    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: 'entitlement.revoked',
      subject: { type: 'user', id: 'member-1' },
    });
  });

  it('refreshes the page it changed', async () => {
    await revokeEntitlementAction({}, form(GOOD));

    expect(revalidatePath).toHaveBeenCalledWith('/admin/members');
  });
});

describe('refunding an order', () => {
  it('needs admin, not merely staff', async () => {
    await refundOrderAction({}, form(REFUND));

    /* Support runs the panel because remediation is what support is
       for. This takes money out of the business. */
    expect(requireAdmin).toHaveBeenCalledTimes(1);
    expect(requireStaff).not.toHaveBeenCalled();
  });

  it('asks Stripe for nothing when the guard refuses', async () => {
    requireAdmin.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(refundOrderAction({}, form(REFUND))).rejects.toThrow();
    expect(stripeRefund).not.toHaveBeenCalled();
    expect(findOrder).not.toHaveBeenCalled();
  });

  it('insists on a reason', async () => {
    const result = await refundOrderAction({}, form({ orderId: 'order-1' }));

    /* The first question anybody asks months later, usually of
       somebody who was not there. */
    expect(result.error).toMatch(/say why/i);
    expect(stripeRefund).not.toHaveBeenCalled();
  });

  it('will not refund an order that is not paid', async () => {
    findOrder.mockResolvedValue({ ...PAID_ORDER, status: 'refunded' });

    const result = await refundOrderAction({}, form(REFUND));

    expect(result.error).toMatch(/refunded/i);
    expect(stripeRefund).not.toHaveBeenCalled();
  });

  it('will not refund an order with no Stripe payment on it', async () => {
    findOrder.mockResolvedValue({ ...PAID_ORDER, stripePaymentIntentId: null });

    const result = await refundOrderAction({}, form(REFUND));

    expect(result.error).toMatch(/no Stripe payment/i);
    expect(stripeRefund).not.toHaveBeenCalled();
  });

  it('passes the order id so Stripe can refuse a second attempt', async () => {
    await refundOrderAction({}, form(REFUND));

    /* The gateway turns this into an idempotency key. Without it a
       double-clicked button sends the money twice. */
    expect(stripeRefund).toHaveBeenCalledWith({
      orderId: 'order-1',
      paymentIntentId: 'pi_1',
    });
  });

  it('leaves the order status and the access alone', async () => {
    const result = await refundOrderAction({}, form(REFUND));

    /*
     * The charge.refunded webhook owns both, and has since phase 3.
     * Doing it here as well gives one fact two writers, and a refund
     * taken in the Stripe dashboard would then behave differently from
     * one taken here.
     */
    expect(result.done).toMatch(/when Stripe confirms/i);
    expect(revoke).not.toHaveBeenCalled();
  });

  it('records who, how much, and why', async () => {
    await refundOrderAction({}, form(REFUND));

    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: 'order.refunded',
      actor: { role: 'admin' },
      subject: { type: 'order', id: 'order-1' },
      details: {
        reason: 'Duplicate purchase',
        amountCents: 4900,
        stripeRefundId: 're_1',
      },
    });
  });

  it('records the amount Stripe actually reversed, not the order total', async () => {
    stripeRefund.mockResolvedValue({
      id: 're_2',
      amountCents: 1000,
      status: 'succeeded',
    });

    await refundOrderAction({}, form(REFUND));

    /* If the two ever disagree, the log should say what happened to
       the money rather than what we meant to happen. */
    expect(record.mock.calls[0]?.[0]?.details?.amountCents).toBe(1000);
  });

  it('says so when Stripe is not configured, rather than throwing', async () => {
    stripeConfigured.mockReturnValue(false);

    const result = await refundOrderAction({}, form(REFUND));

    expect(result.error).toMatch(/not configured/i);
    expect(stripeRefund).not.toHaveBeenCalled();
  });

  it('does not record the same refund twice when Stripe replays it', async () => {
    auditList.mockResolvedValue({
      events: [
        {
          action: 'order.refunded',
          details: { stripeRefundId: 're_1' },
        },
      ],
      more: false,
    });

    const result = await refundOrderAction({}, form(REFUND));

    /*
     * Found by doing it for real: the idempotency key moved the money
     * once and we wrote the entry twice, in a log nobody can edit.
     * Whoever read it later would see two refunds.
     */
    expect(result.error).toMatch(/already refunded/i);
    expect(record).not.toHaveBeenCalled();
  });

  it('still records a genuinely different refund on the same order', async () => {
    auditList.mockResolvedValue({
      events: [
        { action: 'order.refunded', details: { stripeRefundId: 're_OLD' } },
      ],
      more: false,
    });

    await refundOrderAction({}, form(REFUND));

    /* Matching on the order alone would make a second, legitimate
       refund invisible. It is the refund id that identifies a replay. */
    expect(record).toHaveBeenCalledTimes(1);
  });
});
