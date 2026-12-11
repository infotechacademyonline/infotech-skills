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
const findByEmail = vi.fn();
const findBySlug = vi.fn();
const grant = vi.fn();
const revoke = vi.fn();
const record = vi.fn();
const revalidatePath = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (p: string) => revalidatePath(p),
}));
vi.mock('@/db', () => ({ getDb: () => ({}) }));
vi.mock('./server/guard', () => ({ requireStaff: () => requireStaff() }));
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
  audit: () => ({ record: (e: unknown) => record(e) }),
}));

import { grantEntitlementAction, revokeEntitlementAction } from './actions';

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
