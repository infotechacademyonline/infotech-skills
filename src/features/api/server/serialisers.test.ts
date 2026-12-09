/**
 * serialisers.test.ts
 *
 * Most of these tests assert ABSENCE, which is unusual enough to explain.
 *
 * A serialiser that returns the right fields is easy to get right and
 * easy to keep right. A serialiser that does not LEAK is the one that
 * decays, because leaking is what happens when somebody adds a column
 * and nothing objects. So the technique throughout is to hand each
 * function a row carrying secrets it must not publish, and assert the
 * output does not contain them.
 *
 * The rows below are deliberately wider than the declared parameter
 * types - cast through `as` - because that is exactly the situation being
 * defended against: a real `orders` row is wider than what we publish,
 * and will get wider still.
 */
import { describe, expect, it } from 'vitest';
import { money } from '@/lib/money';
import {
  entitlementJson,
  isoDate,
  isoDateOrNull,
  moneyJson,
  orderItemJson,
  orderJson,
  orderSummaryJson,
  productDetailJson,
  productSummaryJson,
} from './serialisers';

const AT = new Date('2026-12-09T10:30:00.000Z');

describe('dates', () => {
  it('serialises as ISO 8601 in UTC', () => {
    expect(isoDate(AT)).toBe('2026-12-09T10:30:00.000Z');
  });

  it('keeps null as null rather than inventing an epoch', () => {
    /*
     * The tempting bug is `new Date(null)`, which is 1970 - a date that
     * looks real and sorts first. Null means "does not expire" for an
     * entitlement, and that is not a point in time.
     */
    expect(isoDateOrNull(null)).toBeNull();
    expect(isoDateOrNull(AT)).toBe('2026-12-09T10:30:00.000Z');
  });
});

describe('money', () => {
  it('publishes integer cents and a currency, never a float', () => {
    expect(moneyJson(money(1999))).toEqual({
      amountCents: 1999,
      currency: 'USD',
    });
  });

  it('keeps null distinct from zero', () => {
    /*
     * A free product has no price row. That is not a price of zero, and
     * the API must not flatten the two - a client showing "$0.00" where
     * we mean "Free" is the visible symptom.
     */
    expect(moneyJson(null)).toBeNull();
  });

  it('does not carry fields added to Money later', () => {
    const wide = { ...money(500), displayLocale: 'en-NG' } as ReturnType<
      typeof money
    >;

    expect(moneyJson(wide)).toEqual({ amountCents: 500, currency: 'USD' });
  });
});

describe('products', () => {
  const source = {
    slug: 'algebra-1',
    title: 'Algebra I',
    subtitle: 'Foundations',
    level: 'beginner',
    isFree: false,
    membersIncluded: true,
    price: money(2500),
    tracks: [{ slug: 'maths', name: 'Maths', id: 'trk_1', icon: 'x' }],
  };

  it('publishes the summary fields', () => {
    expect(productSummaryJson(source)).toEqual({
      slug: 'algebra-1',
      title: 'Algebra I',
      subtitle: 'Foundations',
      level: 'beginner',
      isFree: false,
      membersIncluded: true,
      price: { amountCents: 2500, currency: 'USD' },
      tracks: [{ slug: 'maths', name: 'Maths' }],
    });
  });

  it('reduces a track to slug and name, dropping its id', () => {
    const [track] = productSummaryJson(source).tracks;

    expect(track).not.toHaveProperty('id');
    expect(track).not.toHaveProperty('icon');
    expect(track).not.toHaveProperty('colourToken');
  });

  it('never publishes the storage key, the checksum or the primary key', () => {
    /*
     * The load-bearing test of this file. A storage key IS the download;
     * publishing one on a PUBLIC product endpoint would hand over every
     * paid workbook. The primary key is merely internal, but an id a
     * client can see is an id a client will depend on.
     */
    const detail = productDetailJson({
      ...source,
      descriptionMd: '# Hello',
      type: 'workbook',
      pageCount: 120,
      versionLabel: 'v2',
      cover: { url: 'https://cdn.example/cover.png' },
      id: 'prd_secret',
      storageKey: 's3://bucket/algebra-1-v2.pdf',
      checksum: 'sha256:abc',
    } as Parameters<typeof productDetailJson>[0]);

    expect(detail).not.toHaveProperty('storageKey');
    expect(detail).not.toHaveProperty('checksum');
    expect(detail).not.toHaveProperty('id');
    expect(JSON.stringify(detail)).not.toContain('s3://');
    expect(JSON.stringify(detail)).not.toContain('prd_secret');
  });

  it('flattens the cover to a url, and tolerates having none', () => {
    const base = {
      ...source,
      descriptionMd: null,
      type: 'workbook',
      pageCount: null,
      versionLabel: null,
    };

    expect(
      productDetailJson({ ...base, cover: { url: 'https://cdn/x.png' } })
        .coverUrl,
    ).toBe('https://cdn/x.png');
    expect(productDetailJson({ ...base, cover: null }).coverUrl).toBeNull();
  });
});

describe('orders', () => {
  const item = {
    productSlug: 'algebra-1',
    productTitle: 'Algebra I',
    quantity: 3,
    unitAmountCents: 2500,
    id: 'itm_1',
    productId: 'prd_1',
    priceId: 'prc_1',
  };

  const source = {
    id: 'ord_1',
    status: 'paid',
    subtotalCents: 7500,
    discountCents: 0,
    taxCents: 0,
    totalCents: 7500,
    currency: 'USD',
    createdAt: AT,
    items: [item],
    /* Everything below must never appear in a response. */
    userId: 'usr_1',
    email: 'buyer@example.com',
    updatedAt: AT,
    stripeCheckoutSessionId: 'cs_live_SECRET',
    stripePaymentIntentId: 'pi_live_SECRET',
  };

  it('publishes the money and the status', () => {
    const json = orderJson(source);

    expect(json.id).toBe('ord_1');
    expect(json.status).toBe('paid');
    expect(json.totalCents).toBe(7500);
    expect(json.currency).toBe('USD');
    expect(json.createdAt).toBe('2026-12-09T10:30:00.000Z');
  });

  it('never publishes the email, the user id or the Stripe ids', () => {
    /*
     * The most important test in the file.
     *
     * A checkout session id is not just an identifier, it is a
     * CAPABILITY: /checkout/success looks an order up by it. Publishing
     * one turns a read of your own order into a key. The email is
     * personal data, and `userId` is an internal handle.
     *
     * Asserting on the serialised string as well as the properties is
     * deliberate - it would catch a secret smuggled inside a nested
     * object, which `not.toHaveProperty` would miss.
     */
    const json = orderJson(source);

    expect(json).not.toHaveProperty('email');
    expect(json).not.toHaveProperty('userId');
    expect(json).not.toHaveProperty('updatedAt');
    expect(json).not.toHaveProperty('stripeCheckoutSessionId');
    expect(json).not.toHaveProperty('stripePaymentIntentId');

    const serialised = JSON.stringify(json);
    expect(serialised).not.toContain('buyer@example.com');
    expect(serialised).not.toContain('cs_live_SECRET');
    expect(serialised).not.toContain('pi_live_SECRET');
    expect(serialised).not.toContain('usr_1');
  });

  it('drops the internal ids from a line item', () => {
    const json = orderItemJson(item);

    expect(json).not.toHaveProperty('id');
    expect(json).not.toHaveProperty('productId');
    expect(json).not.toHaveProperty('priceId');
  });

  it('computes the line total by exact integer multiplication', () => {
    expect(orderItemJson(item).lineTotalCents).toBe(7500);
  });

  it('computes a line total that a float would get wrong', () => {
    /*
     * 0.07 * 3 is 0.21000000000000002 in floating point. In cents it is
     * 7 * 3 = 21, exactly - which is the whole argument for integers.
     */
    expect(
      orderItemJson({ ...item, unitAmountCents: 7, quantity: 3 })
        .lineTotalCents,
    ).toBe(21);
  });

  it('summarises without claiming the order has no items', () => {
    const json = orderSummaryJson(source);

    /*
     * Absent, not empty. `items: []` would be a false statement about an
     * order that has three.
     */
    expect(json).not.toHaveProperty('items');
    expect(json).not.toHaveProperty('email');
    expect(json).toEqual({
      id: 'ord_1',
      status: 'paid',
      totalCents: 7500,
      currency: 'USD',
      createdAt: '2026-12-09T10:30:00.000Z',
    });
  });
});

describe('entitlements', () => {
  const source = {
    productSlug: 'algebra-1',
    productTitle: 'Algebra I',
    access: 'download',
    source: 'purchase',
    endsAt: null,
    createdAt: AT,
    id: 'ent_1',
    productId: 'prd_1',
    orderId: 'ord_1',
    userId: 'usr_1',
  };

  it('renames createdAt to what it means to a reader', () => {
    expect(entitlementJson(source).grantedAt).toBe('2026-12-09T10:30:00.000Z');
    expect(entitlementJson(source)).not.toHaveProperty('createdAt');
  });

  it('drops the join keys', () => {
    const json = entitlementJson(source);

    expect(json).not.toHaveProperty('id');
    expect(json).not.toHaveProperty('productId');
    expect(json).not.toHaveProperty('orderId');
    expect(json).not.toHaveProperty('userId');
  });

  it('keeps a null expiry as null', () => {
    expect(entitlementJson(source).endsAt).toBeNull();
    expect(entitlementJson({ ...source, endsAt: AT }).endsAt).toBe(
      '2026-12-09T10:30:00.000Z',
    );
  });
});
