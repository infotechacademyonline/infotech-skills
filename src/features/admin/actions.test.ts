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
const requireEditor = vi.fn();
const productDetail = vi.fn();
const setStatus = vi.fn();
const makeCurrent = vi.fn();
const findOrder = vi.fn();
const stripeRefund = vi.fn();
const stripeConfigured = vi.fn();
const findByEmail = vi.fn();
const findBySlug = vi.fn();
const grant = vi.fn();
const revoke = vi.fn();
const updateDetails = vi.fn();
const updateCommerce = vi.fn();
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
  requireEditor: () => requireEditor(),
}));
vi.mock('./server/products', () => ({
  createAdminProductsRepository: () => ({
    detail: (slug: string) => productDetail(slug),
    setStatus: (id: string, status: string) => setStatus(id, status),
    makeVersionCurrent: (p: string, v: string) => makeCurrent(p, v),
    updateDetails: (id: string, values: unknown) => updateDetails(id, values),
    updateCommerce: (id: string, values: unknown) => updateCommerce(id, values),
  }),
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
  promoteVersionAction,
  refundOrderAction,
  revokeEntitlementAction,
  saveProductTabAction,
  setProductStatusAction,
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

const VERSION_OLD = { id: 'ver-old', versionLabel: '1.0', isCurrent: true };
const VERSION_NEW = { id: 'ver-new', versionLabel: '2.0', isCurrent: false };

const WORKBOOK = {
  id: 'prod-1',
  slug: 'trace-incident-investigation',
  title: 'Trace an Incident',
  status: 'draft',
  hasCurrentVersion: true,
  versions: [VERSION_NEW, VERSION_OLD],
};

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
  requireEditor.mockResolvedValue({ ...STAFF, role: 'editor' });
  productDetail.mockResolvedValue(WORKBOOK);
  setStatus.mockResolvedValue(undefined);
  makeCurrent.mockResolvedValue(1);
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

describe('putting a workbook on sale', () => {
  it('needs editor, not support', async () => {
    await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'published' }),
    );

    /* Nobody handling a support ticket should be one misclick from
       unpublishing the catalogue. */
    expect(requireEditor).toHaveBeenCalledTimes(1);
    expect(requireStaff).not.toHaveBeenCalled();
  });

  it('changes nothing when the guard refuses', async () => {
    requireEditor.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(
      setProductStatusAction(
        {},
        form({ slug: WORKBOOK.slug, status: 'published' }),
      ),
    ).rejects.toThrow();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('REFUSES to publish a workbook with no current version', async () => {
    productDetail.mockResolvedValue({ ...WORKBOOK, hasCurrentVersion: false });

    const result = await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'published' }),
    );

    /*
     * The worst state the shop can be in: somebody pays and receives
     * nothing, and the first anyone hears of it is an email from them.
     */
    expect(result.error).toMatch(/cannot be delivered/i);
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('still allows UNpublishing one with no current version', async () => {
    productDetail.mockResolvedValue({
      ...WORKBOOK,
      status: 'published',
      hasCurrentVersion: false,
    });

    const result = await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'draft' }),
    );

    /* The check exists to stop undeliverable things going ON sale.
       Blocking the fix would be precisely backwards. */
    expect(result.done).toBeTruthy();
    expect(setStatus).toHaveBeenCalledWith('prod-1', 'draft');
  });

  it('records nothing when the status already matches', async () => {
    const result = await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'draft' }),
    );

    expect(result.error).toMatch(/already draft/i);
    expect(setStatus).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('refuses a status it does not know', async () => {
    const result = await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'on-fire' }),
    );

    expect(result.error).toBeTruthy();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('logs where it moved from, not just where it moved to', async () => {
    await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'published' }),
    );

    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: 'product.updated',
      details: { from: 'draft', to: 'published' },
    });
  });

  it('refreshes the storefront, not only the panel', async () => {
    await setProductStatusAction(
      {},
      form({ slug: WORKBOOK.slug, status: 'published' }),
    );

    /* Staff would otherwise reasonably believe it had not worked. */
    expect(revalidatePath).toHaveBeenCalledWith('/shop');
    expect(revalidatePath).toHaveBeenCalledWith(`/products/${WORKBOOK.slug}`);
  });
});

describe('changing which file buyers receive', () => {
  it('needs editor', async () => {
    requireEditor.mockRejectedValue(new Error('NEXT_NOT_FOUND'));

    await expect(
      promoteVersionAction(
        {},
        form({ slug: WORKBOOK.slug, versionId: 'ver-new' }),
      ),
    ).rejects.toThrow();
    expect(makeCurrent).not.toHaveBeenCalled();
  });

  it('refuses a version belonging to another workbook', async () => {
    const result = await promoteVersionAction(
      {},
      form({ slug: WORKBOOK.slug, versionId: 'ver-somebody-elses' }),
    );

    /* Pasting the wrong id must not leave a product pointing at
       another product's file. */
    expect(result.error).toMatch(/does not belong/i);
    expect(makeCurrent).not.toHaveBeenCalled();
  });

  it('does nothing when it is already current', async () => {
    const result = await promoteVersionAction(
      {},
      form({ slug: WORKBOOK.slug, versionId: 'ver-old' }),
    );

    expect(result.error).toMatch(/already the current/i);
    expect(makeCurrent).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('records what it replaced, which is what a rollback needs', async () => {
    await promoteVersionAction(
      {},
      form({ slug: WORKBOOK.slug, versionId: 'ver-new' }),
    );

    expect(record.mock.calls[0]?.[0]).toMatchObject({
      action: 'version.promoted',
      subject: { type: 'version', id: 'ver-new' },
      details: { versionLabel: '2.0', replaced: '1.0' },
    });
  });

  it('writes no entry when the update moved no rows', async () => {
    makeCurrent.mockResolvedValue(0);

    const result = await promoteVersionAction(
      {},
      form({ slug: WORKBOOK.slug, versionId: 'ver-new' }),
    );

    expect(result.error).toBeTruthy();
    expect(record).not.toHaveBeenCalled();
  });
});

/**
 * The Details tab posts both halves of a workbook at once, and the two
 * halves must stay in their own lanes: price is append-only and belongs
 * to updateCommerce, so updateDetails must never be handed one.
 */
describe('saving a workbook’s Details tab', () => {
  const FULL = {
    id: 'prod-1',
    title: 'Trace an Incident',
    slug: 'trace-an-incident',
    subtitle: 'Old summary',
    level: 'beginner',
    trackId: 'track-1',
    amountCents: 2900,
    downloadLimit: 5,
    membersIncluded: true,
    stampDownloads: true,
  };

  const EDITOR = {
    id: 'staff-9',
    email: 'editor@infotechskills.test',
    role: 'editor',
  };

  const good = {
    currentSlug: 'trace-an-incident',
    title: 'Trace an Incident',
    slug: 'trace-an-incident',
    subtitle: 'A new summary',
    level: 'intermediate',
    trackId: 'track-2',
    price: '39.00',
    downloadLimit: '7',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireEditor.mockResolvedValue(EDITOR);
    productDetail.mockResolvedValue(FULL);
  });

  /*
   * The guard is the whole security story for an action: the page that
   * draws the Save button is not in the request path.
   */
  it('refuses anyone who is not an editor', async () => {
    requireEditor.mockRejectedValue(new Error('nope'));

    await expect(saveProductTabAction({}, form(good))).rejects.toThrow();
    expect(updateDetails).not.toHaveBeenCalled();
    expect(updateCommerce).not.toHaveBeenCalled();
  });

  it('sends the details to updateDetails and nothing about money', async () => {
    await saveProductTabAction({}, form(good));

    expect(updateDetails).toHaveBeenCalledWith('prod-1', {
      title: 'Trace an Incident',
      slug: 'trace-an-incident',
      subtitle: 'A new summary',
      level: 'intermediate',
      trackId: 'track-2',
    });

    const [, values] = updateDetails.mock.calls[0] as [string, object];
    expect(values).not.toHaveProperty('amountCents');
    expect(values).not.toHaveProperty('isFree');
  });

  it('sends the money to updateCommerce, in cents', async () => {
    await saveProductTabAction(
      {},
      form({ ...good, price: '39.10', membersIncluded: 'on' }),
    );

    expect(updateCommerce).toHaveBeenCalledWith('prod-1', {
      amountCents: 3910,
      downloadLimit: 7,
      membersIncluded: true,
      stampDownloads: false,
    });
  });

  /* An empty box is free, which is not a price of zero. */
  it('reads an empty price as free', async () => {
    await saveProductTabAction({}, form({ ...good, price: '' }));

    const [, values] = updateCommerce.mock.calls[0] as [
      string,
      { amountCents: number | null },
    ];
    expect(values.amountCents).toBeNull();
  });

  it('clears the track when none is chosen', async () => {
    await saveProductTabAction({}, form({ ...good, trackId: '' }));

    const [, values] = updateDetails.mock.calls[0] as [
      string,
      { trackId: string | null },
    ];
    expect(values.trackId).toBeNull();
  });

  it('turns a checkbox nobody ticked into false, not into "leave it"', async () => {
    await saveProductTabAction({}, form(good));

    const [, values] = updateCommerce.mock.calls[0] as [
      string,
      { membersIncluded: boolean; stampDownloads: boolean },
    ];
    expect(values.membersIncluded).toBe(false);
    expect(values.stampDownloads).toBe(false);
  });

  it('rejects a web address with spaces or capitals', async () => {
    const result = await saveProductTabAction(
      {},
      form({ ...good, slug: 'Trace An Incident' }),
    );

    expect(result.error).toMatch(/web address/i);
    expect(updateDetails).not.toHaveBeenCalled();
  });

  it('rejects a level it does not recognise', async () => {
    const result = await saveProductTabAction(
      {},
      form({ ...good, level: 'expert' }),
    );

    expect(result.error).toBeTruthy();
    expect(updateDetails).not.toHaveBeenCalled();
  });

  it('rejects a price that is not a number', async () => {
    const result = await saveProductTabAction(
      {},
      form({ ...good, price: 'free please' }),
    );

    expect(result.error).toMatch(/not a number/i);
    expect(updateCommerce).not.toHaveBeenCalled();
  });

  it('rejects a download limit of nought', async () => {
    const result = await saveProductTabAction(
      {},
      form({ ...good, downloadLimit: '0' }),
    );

    expect(result.error).toMatch(/whole number/i);
    expect(updateCommerce).not.toHaveBeenCalled();
  });

  /*
   * Nothing is written if the price is nonsense, including the details
   * half, so a rejected save does not leave a half-changed workbook.
   */
  it('writes neither half when one is invalid', async () => {
    await saveProductTabAction({}, form({ ...good, price: 'abc' }));

    expect(updateDetails).not.toHaveBeenCalled();
    expect(updateCommerce).not.toHaveBeenCalled();
  });

  it('records what changed in the audit log', async () => {
    await saveProductTabAction({}, form(good));

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'product.updated',
        details: expect.objectContaining({
          subtitle: { from: 'Old summary', to: 'A new summary' },
          amountCents: { from: 2900, to: 3900 },
          trackId: { from: 'track-1', to: 'track-2' },
        }),
      }),
    );
  });

  /* A renamed workbook answers on a new address; the old one 404s. */
  it('sends the browser to the new address when the slug changes', async () => {
    const result = await saveProductTabAction(
      {},
      form({ ...good, slug: 'trace-an-incident-2' }),
    );

    expect(result.redirect).toBe(
      '/admin/products/trace-an-incident-2?tab=details',
    );
  });

  it('names the field when the web address is taken', async () => {
    /*
     * Once, not for good: clearAllMocks between tests clears the calls
     * but leaves an implementation in place, and a rejection left
     * standing fails whichever test runs next.
     */
    updateDetails.mockRejectedValueOnce(
      new Error('duplicate key value violates unique constraint'),
    );

    const result = await saveProductTabAction(
      {},
      form({ ...good, slug: 'already-taken' }),
    );

    expect(result.error).toMatch(/already in use/i);
    expect(result.redirect).toBeUndefined();
  });

  it('stays put when the slug is unchanged', async () => {
    const result = await saveProductTabAction({}, form(good));

    expect(result.redirect).toBeUndefined();
    expect(result.done).toMatch(/saved/i);
  });
});
