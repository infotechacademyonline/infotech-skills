/**
 * money.test.ts
 * Tests for the money module. Prices used here are the real suggested prices
 * from blueprint section 4, so the cases match what the store will do.
 */
import { describe, expect, it } from 'vitest';
import {
  add,
  allocate,
  applyFixedOff,
  applyPercentOff,
  clampToZero,
  format,
  isNegative,
  MoneyError,
  money,
  multiply,
  parseAmount,
  percentOff,
  subtract,
  sum,
  zero,
} from './money';

/*
 * This first block tests JavaScript, not our code. It is here on purpose:
 * it is executable evidence of why the rest of the module exists. If someone
 * later proposes "let's just store dollars as numbers", this is the answer.
 */
describe('why money is never a decimal number', () => {
  it('cannot represent simple decimal sums exactly', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(0.1 + 0.2).toBeCloseTo(0.3); // "close" is not good enough for money
  });

  it('drifts on a real bundle price: 3 workbooks at $29.00, 35% off', () => {
    const asDecimal = 29.0 * 3 * 0.65;
    expect(asDecimal).not.toBe(56.55);
    expect(asDecimal).toBe(56.550000000000004);
  });

  it('drifts again when each line is discounted and then summed', () => {
    const lines = [29.0, 24.0, 19.0];
    const total = lines.reduce((acc, price) => acc + (price - price * 0.35), 0);
    expect(total).not.toBe(46.8);
  });

  it('rounds the wrong way with toFixed, which is the usual "fix"', () => {
    // Both of these should round up on the half, and do not.
    expect((1.005).toFixed(2)).toBe('1.00');
    expect((8.575).toFixed(2)).toBe('8.57');
  });

  it('has none of these problems in whole cents', () => {
    const pack = multiply(money(2900), 3);
    expect(applyPercentOff(pack, 35).amountCents).toBe(5655);
  });
});

describe('money()', () => {
  it('builds an exact amount', () => {
    expect(money(2900)).toEqual({ amountCents: 2900, currency: 'USD' });
  });

  it('defaults to USD', () => {
    expect(money(1400).currency).toBe('USD');
  });

  it('rejects fractional cents, which are always a bug upstream', () => {
    expect(() => money(29.5)).toThrow(MoneyError);
    expect(() => money(0.1)).toThrow(/whole number of cents/);
  });

  it('rejects amounts beyond safe integer precision', () => {
    expect(() => money(Number.MAX_SAFE_INTEGER + 2)).toThrow(MoneyError);
  });

  it('allows negative amounts, for refunds and credits', () => {
    expect(money(-2900).amountCents).toBe(-2900);
  });
});

describe('add / subtract / sum', () => {
  it('adds the Career Launch Pack: $24 + $19 + $19 + free', () => {
    const total = sum([money(2400), money(1900), money(1900), zero()]);
    expect(total.amountCents).toBe(6200);
  });

  it('sums an empty cart to zero', () => {
    expect(sum([]).amountCents).toBe(0);
  });

  it('subtracts', () => {
    expect(subtract(money(2900), money(1400)).amountCents).toBe(1500);
  });

  it('can go negative, so callers must decide what that means', () => {
    expect(isNegative(subtract(money(1400), money(2900)))).toBe(true);
  });

  it('refuses to mix currencies', () => {
    const usd = money(2900, 'USD');
    // Cast only to prove the guard fires; TypeScript already blocks this.
    const other = {
      amountCents: 2900,
      currency: 'EUR',
    } as unknown as typeof usd;
    expect(() => add(usd, other)).toThrow(/Cannot mix/);
  });
});

describe('multiply', () => {
  it('multiplies by a quantity', () => {
    expect(multiply(money(2400), 4).amountCents).toBe(9600);
  });

  it('gives zero for a quantity of zero', () => {
    expect(multiply(money(2400), 0).amountCents).toBe(0);
  });

  it('rejects fractional or negative quantities', () => {
    expect(() => multiply(money(2400), 1.5)).toThrow(MoneyError);
    expect(() => multiply(money(2400), -1)).toThrow(/non-negative/);
  });
});

describe('percentOff', () => {
  it('takes 30% off a $29.00 workbook', () => {
    expect(percentOff(money(2900), 30).amountCents).toBe(870);
  });

  it('rounds half away from zero rather than truncating', () => {
    // 2900 * 0.35 = 1015 exactly; 1501 * 0.5 = 750.5 rounds to 751.
    expect(percentOff(money(1501), 50).amountCents).toBe(751);
  });

  it('rounds a refund the same way it rounds a charge', () => {
    expect(percentOff(money(-1501), 50).amountCents).toBe(-751);
  });

  it('handles the boundaries', () => {
    expect(percentOff(money(2900), 0).amountCents).toBe(0);
    expect(percentOff(money(2900), 100).amountCents).toBe(2900);
  });

  it('rejects impossible percentages', () => {
    expect(() => percentOff(money(2900), -1)).toThrow(MoneyError);
    expect(() => percentOff(money(2900), 101)).toThrow(/between 0 and 100/);
    expect(() => percentOff(money(2900), Number.NaN)).toThrow(MoneyError);
  });

  it('gives members 30% off, per blueprint section 5', () => {
    expect(applyPercentOff(money(2900), 30).amountCents).toBe(2030);
  });
});

describe('applyFixedOff', () => {
  it('takes a fixed coupon off', () => {
    expect(applyFixedOff(money(2900), money(500)).amountCents).toBe(2400);
  });

  it('never leaves the store owing the buyer money', () => {
    expect(applyFixedOff(money(1400), money(5000)).amountCents).toBe(0);
  });
});

describe('clampToZero', () => {
  it('leaves positives alone and floors negatives', () => {
    expect(clampToZero(money(2900)).amountCents).toBe(2900);
    expect(clampToZero(money(-2900)).amountCents).toBe(0);
  });
});

describe('allocate', () => {
  it('splits a basket discount back across lines without losing a cent', () => {
    // $10.00 discount across the Data Analyst Pack: $29, $29, $24.
    // Exact shares are 353.66, 353.66, 292.68. Flooring gives 998, leaving
    // 2 cents, which go to the two largest ratios (the tied $29 lines).
    const parts = allocate(money(1000), [2900, 2900, 2400]);
    expect(parts.map((p) => p.amountCents)).toEqual([354, 354, 292]);
    expect(sum(parts).amountCents).toBe(1000);
  });

  it('handles a remainder that cannot divide evenly', () => {
    const parts = allocate(money(100), [1, 1, 1]);
    expect(parts.map((p) => p.amountCents)).toEqual([34, 33, 33]);
    expect(sum(parts).amountCents).toBe(100);
  });

  it('allocates a negative total, for refunds', () => {
    const parts = allocate(money(-100), [1, 1, 1]);
    expect(sum(parts).amountCents).toBe(-100);
  });

  it('gives everything to the only part', () => {
    expect(allocate(money(2900), [1])[0]?.amountCents).toBe(2900);
  });

  it('rejects input it cannot split', () => {
    expect(() => allocate(money(1000), [])).toThrow(/zero parts/);
    expect(() => allocate(money(1000), [0, 0])).toThrow(/not all be zero/);
    expect(() => allocate(money(1000), [-1, 2])).toThrow(/non-negative/);
  });
});

describe('format', () => {
  it('formats for display', () => {
    expect(format(money(2900))).toBe('$29.00');
    expect(format(money(0))).toBe('$0.00');
  });

  it('always shows both decimal places', () => {
    expect(format(money(2950))).toBe('$29.50');
    expect(format(money(2905))).toBe('$29.05');
  });

  it('formats negatives for refund lines', () => {
    expect(format(money(-2900))).toBe('-$29.00');
  });
});

describe('parseAmount', () => {
  it('accepts what an admin actually types', () => {
    expect(parseAmount('29').amountCents).toBe(2900);
    expect(parseAmount('29.00').amountCents).toBe(2900);
    expect(parseAmount('29.5').amountCents).toBe(2950);
    expect(parseAmount(' $1,234.56 ').amountCents).toBe(123456);
  });

  it('accepts zero, for the free CertReady workbook', () => {
    expect(parseAmount('0').amountCents).toBe(0);
  });

  it('parses negatives', () => {
    expect(parseAmount('-29.00').amountCents).toBe(-2900);
  });

  it('refuses anything that is not a price', () => {
    expect(() => parseAmount('')).toThrow(MoneyError);
    expect(() => parseAmount('free')).toThrow(/not a valid price/i);
    expect(() => parseAmount('29.999')).toThrow(MoneyError);
    expect(() => parseAmount('1e3')).toThrow(MoneyError);
  });

  it('round-trips through format for whole-cent values', () => {
    expect(format(parseAmount('29.05'))).toBe('$29.05');
  });
});
