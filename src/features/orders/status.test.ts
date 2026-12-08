/**
 * status.test.ts
 * Unit tests for the order lifecycle rules.
 * Called by: vitest.
 *
 * Fast, no database, no Stripe. The point of isolating these rules in a pure
 * module is that every case below runs in microseconds, so there is no excuse
 * for leaving any of them out.
 */
import { describe, expect, it } from 'vitest';
import {
  canTransition,
  isOrderStatus,
  isPaidStatus,
  isTerminalStatus,
  ORDER_STATUS,
  type OrderStatus,
} from './status';

describe('isOrderStatus', () => {
  it.each(ORDER_STATUS)('accepts %s', (status) => {
    expect(isOrderStatus(status)).toBe(true);
  });

  it.each([
    ['a status we do not have', 'cancelled'],
    ['Stripe vocabulary we never store', 'complete'],
    ['wrong case', 'PAID'],
    ['empty', ''],
    ['whitespace', ' paid '],
  ])('rejects %s', (_why, value) => {
    expect(isOrderStatus(value)).toBe(false);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 1],
    ['an object', { status: 'paid' }],
    ['an array', ['paid']],
  ])('rejects %s without throwing', (_why, value) => {
    expect(isOrderStatus(value)).toBe(false);
  });

  /*
   * The prototype-chain trap, asserted rather than assumed. 'toString' and
   * 'constructor' are properties of every object in JavaScript, so a naive
   * `value in map` or `map[value]` check treats them as real statuses.
   */
  it.each(['toString', 'constructor', 'hasOwnProperty', '__proto__'])(
    'rejects the inherited property %s',
    (value) => {
      expect(isOrderStatus(value)).toBe(false);
    },
  );
});

describe('canTransition', () => {
  it('lets a pending order be paid', () => {
    expect(canTransition('pending', 'paid')).toBe(true);
  });

  it('lets a pending order fail', () => {
    expect(canTransition('pending', 'failed')).toBe(true);
  });

  it('lets a paid order be refunded, fully or partly', () => {
    expect(canTransition('paid', 'refunded')).toBe(true);
    expect(canTransition('paid', 'partially_refunded')).toBe(true);
  });

  it('lets a partly refunded order become fully refunded', () => {
    expect(canTransition('partially_refunded', 'refunded')).toBe(true);
  });

  /*
   * The three real-world failures named in status.ts. Each of these is a
   * webhook Stripe can and does deliver out of order.
   */
  it('refuses to un-refund an order (redelivered completed event)', () => {
    expect(canTransition('refunded', 'paid')).toBe(false);
  });

  it('refuses to fail a paid order (late async_payment_failed)', () => {
    expect(canTransition('paid', 'failed')).toBe(false);
  });

  it('refuses to go from fully back to partly refunded', () => {
    expect(canTransition('refunded', 'partially_refunded')).toBe(false);
  });

  it('refuses to reopen a failed order', () => {
    for (const to of ORDER_STATUS) {
      expect(canTransition('failed', to)).toBe(false);
    }
  });

  it('refuses to skip payment and go straight to refunded', () => {
    expect(canTransition('pending', 'refunded')).toBe(false);
    expect(canTransition('pending', 'partially_refunded')).toBe(false);
  });

  /*
   * Staying put is not a transition. This is the case a redelivered webhook
   * hits, and the one most likely to be waved through by a `!==` check.
   */
  it.each(ORDER_STATUS)('refuses %s -> itself', (status) => {
    expect(canTransition(status, status)).toBe(false);
  });

  it.each([
    ['unknown source', 'cancelled', 'paid'],
    ['unknown target', 'pending', 'cancelled'],
    ['inherited property as source', 'toString', 'paid'],
    ['inherited property as target', 'pending', 'toString'],
    ['null source', null, 'paid'],
    ['undefined target', 'pending', undefined],
  ])('refuses %s without throwing', (_why, from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  /*
   * A guard against the table drifting: every status must appear as a key,
   * or canTransition silently refuses everything from it.
   */
  it('has a rule for every status', () => {
    for (const status of ORDER_STATUS) {
      const reachable = ORDER_STATUS.filter((to) =>
        canTransition(status, to),
      ).length;
      expect(
        reachable > 0 || isTerminalStatus(status),
        `${status} has no outgoing transitions and is not terminal`,
      ).toBe(true);
    }
  });

  /* No cycles: you can never return to a status you have left. */
  it('never allows a return trip', () => {
    for (const a of ORDER_STATUS) {
      for (const b of ORDER_STATUS) {
        if (canTransition(a, b)) {
          expect(canTransition(b, a), `${a} -> ${b} -> ${a} is a cycle`).toBe(
            false,
          );
        }
      }
    }
  });
});

describe('isTerminalStatus', () => {
  it.each<OrderStatus>(['refunded', 'failed'])('%s is final', (status) => {
    expect(isTerminalStatus(status)).toBe(true);
  });

  it.each<OrderStatus>(['pending', 'paid', 'partially_refunded'])(
    '%s is not final',
    (status) => {
      expect(isTerminalStatus(status)).toBe(false);
    },
  );

  it.each([null, undefined, 'cancelled', 'toString'])(
    'returns false for %s rather than throwing',
    (value) => {
      expect(isTerminalStatus(value)).toBe(false);
    },
  );
});

describe('isPaidStatus', () => {
  it('counts paid and partially refunded as money received', () => {
    expect(isPaidStatus('paid')).toBe(true);
    expect(isPaidStatus('partially_refunded')).toBe(true);
  });

  it.each(['pending', 'failed', 'refunded', 'toString', null, undefined])(
    'does not count %s',
    (value) => {
      expect(isPaidStatus(value)).toBe(false);
    },
  );
});
