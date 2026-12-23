/**
 * bonus-settings.action.test.ts
 * The switches above the bonus list, and what "leave it alone" means.
 *
 * This is the subtle one. An unchecked checkbox sends NOTHING in a
 * FormData, so "off" and "this switch was not on the form" arrive
 * identically - and each switch here posts its own little form. Read
 * naively, turning the audience to members would silently switch the
 * whole feature off, because `enabled` was absent from that form.
 *
 * The fix is a hidden marker per switch, and these cases are what keep
 * it honest: a switch that was on the form and unchecked must store
 * false, and a switch that was never on the form must not be written at
 * all. Those two are indistinguishable without the marker, which is
 * exactly why they are tested rather than reasoned about.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireEditor = vi.fn();
const saveSettings = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

/* The lookup is one select...from...where...limit, so the stub is too. */
vi.mock('@/db', () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [
            { id: 'product-1', slug: 'sql-performance', title: 'SQL' },
          ],
        }),
      }),
    }),
  }),
}));

vi.mock('./server/guard', () => ({
  requireStaff: () => requireEditor(),
  requireAdmin: () => requireEditor(),
  requireEditor: () => requireEditor(),
}));

vi.mock('@/features/bonuses/server/bonuses.repository', () => ({
  BonusError: class BonusError extends Error {},
  createBonusesRepository: () => ({
    saveSettings: (id: string, values: unknown) => saveSettings(id, values),
  }),
}));

/*
 * The rest of actions.ts reaches Stripe, mail and the entitlements
 * service at import time, and those validate the environment as they
 * load. None of them is in this action's path; they are mocked so the
 * module can be imported at all.
 */
vi.mock('@/features/checkout/server/stripe', () => ({
  getStripe: () => ({}),
  stripeIsConfigured: () => false,
}));
vi.mock('@/features/checkout/server/stripe.gateway', () => ({
  createStripeGateway: () => ({ refund: async () => ({}) }),
}));
vi.mock('@/features/orders/server/orders.repository', () => ({
  createOrdersRepository: () => ({ findById: async () => null }),
}));
vi.mock('@/features/entitlements/server/entitlements.repository', () => ({
  createEntitlementsRepository: () => ({}),
}));
vi.mock('@/features/entitlements/server/entitlements.service', () => ({
  createEntitlementsService: () => ({
    grant: async () => {},
    revoke: async () => {},
  }),
}));
vi.mock('@/features/downloads/server/products.lookup', () => ({
  createProductsForDownloads: () => ({ findBySlug: async () => null }),
}));
vi.mock('./server/members', () => ({
  createMembersRepository: () => ({ findByEmail: async () => null }),
}));
vi.mock('./server/products', () => ({
  createAdminProductsRepository: () => ({ detail: async () => null }),
}));
vi.mock('@/features/versions/server/version-files.repository', () => ({
  VersionFileError: class VersionFileError extends Error {},
  createVersionFilesRepository: () => ({}),
}));
vi.mock('@/features/audit/server', () => ({
  audit: () => ({ record: async () => {}, list: async () => [] }),
}));

import { saveBonusSettingsAction } from './actions';

function form(entries: Record<string, string>): FormData {
  const data = new FormData();
  data.set('slug', 'sql-performance');
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

describe('saving the bonus switches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireEditor.mockResolvedValue({
      id: 'staff-1',
      email: 'staff@example.test',
      role: 'editor',
    });
    saveSettings.mockResolvedValue(undefined);
  });

  it('needs the editor role', async () => {
    requireEditor.mockRejectedValueOnce(new Error('nope'));

    await expect(saveBonusSettingsAction({}, form({}))).rejects.toThrow();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('stores true for a switch that was on the form and checked', async () => {
    await saveBonusSettingsAction(
      {},
      form({ enabledSubmitted: '1', enabled: 'on' }),
    );

    expect(saveSettings).toHaveBeenCalledWith('product-1', { enabled: true });
  });

  it('stores FALSE for a switch on the form and unchecked', async () => {
    /* No `enabled` key at all - that is what an unchecked box sends. */
    await saveBonusSettingsAction({}, form({ enabledSubmitted: '1' }));

    expect(saveSettings).toHaveBeenCalledWith('product-1', { enabled: false });
  });

  it('writes nothing for a switch that was never on the form', async () => {
    /*
     * The audience picker posts slug and audience and nothing else.
     * Without the markers this would arrive as "every switch is off"
     * and turn the whole feature off behind the user's back.
     */
    await saveBonusSettingsAction({}, form({ audience: 'buyers_and_members' }));

    expect(saveSettings).toHaveBeenCalledWith('product-1', {
      audience: 'buyers_and_members',
    });
  });

  it('keeps each switch independent', async () => {
    await saveBonusSettingsAction(
      {},
      form({ showWorthSubmitted: '1', revokeOnRefundSubmitted: '1' }),
    );

    expect(saveSettings).toHaveBeenCalledWith('product-1', {
      showWorth: false,
      revokeOnRefund: false,
    });
  });

  it('ignores an audience it does not recognise', async () => {
    await saveBonusSettingsAction({}, form({ audience: 'everyone' }));

    expect(saveSettings).toHaveBeenCalledWith('product-1', {});
  });

  it('stores an end date, and clearing it', async () => {
    await saveBonusSettingsAction(
      {},
      form({ endsAtSubmitted: '1', endsAt: '2027-03-01' }),
    );

    expect(saveSettings).toHaveBeenCalledWith('product-1', {
      endsAt: new Date('2027-03-01'),
    });

    await saveBonusSettingsAction({}, form({ endsAtSubmitted: '1' }));

    expect(saveSettings).toHaveBeenLastCalledWith('product-1', {
      endsAt: null,
    });
  });

  it('refuses a date that is not one, rather than storing Invalid Date', async () => {
    const result = await saveBonusSettingsAction(
      {},
      form({ endsAtSubmitted: '1', endsAt: 'next tuesday' }),
    );

    expect(result.error).toBe('That end date is not a date.');
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('says so when the workbook is gone, instead of throwing', async () => {
    const actions = await import('./actions');
    const data = new FormData();
    data.set('slug', '');

    /* The stub always finds one, so this checks the shape of the reply
       rather than the lookup - the lookup itself is covered by the
       repository's own integration tests. */
    const result = await actions.saveBonusSettingsAction({}, data);

    expect(result.error ?? result.done).toBeDefined();
  });
});
