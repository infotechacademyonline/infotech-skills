/**
 * money.ts
 * Every amount of money in this application, in one representation.
 * Called by: cart, checkout, coupons, orders, admin reporting.
 *
 * The rule (blueprint section 10): money is stored and calculated as a whole
 * number of minor units (cents), never as a decimal. 0.1 + 0.2 is not 0.3 in
 * binary floating point, so decimal arithmetic silently drifts. Integers do
 * not drift. Prices only become decimal strings at the moment they are shown
 * to a human.
 */

/** Currencies we price in. Add to this union, never to a loose string. */
export type Currency = 'USD';

/** An exact amount, in the smallest unit of its currency. */
export interface Money {
  readonly amountCents: number;
  readonly currency: Currency;
}

/** Thrown for programmer errors: the wrong currency, a fractional cent. */
export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

/**
 * Rounds to the nearest integer, with exact halves going away from zero.
 *
 * JavaScript's Math.round sends halves towards +Infinity, so Math.round(-2.5)
 * is -2. For money that makes a refund of -2.5 cents differ from a charge of
 * 2.5 cents, which no accountant will accept.
 */
function roundHalfAwayFromZero(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/**
 * Builds a Money value.
 * @throws MoneyError if the amount is not a whole number of cents.
 */
export function money(amountCents: number, currency: Currency = 'USD'): Money {
  if (!Number.isInteger(amountCents)) {
    throw new MoneyError(
      `Amount must be a whole number of cents, received ${amountCents}`,
    );
  }
  if (!Number.isSafeInteger(amountCents)) {
    throw new MoneyError(`Amount is outside the safe integer range`);
  }
  return { amountCents, currency };
}

/** Zero in the given currency. */
export function zero(currency: Currency = 'USD'): Money {
  return { amountCents: 0, currency };
}

/** @throws MoneyError if the two amounts are in different currencies. */
function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new MoneyError(`Cannot mix ${a.currency} and ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountCents + b.amountCents, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountCents - b.amountCents, a.currency);
}

/** Adds a list of amounts. An empty list is zero in `currency`. */
export function sum(
  amounts: readonly Money[],
  currency: Currency = 'USD',
): Money {
  return amounts.reduce((total, next) => add(total, next), zero(currency));
}

/**
 * Multiplies by a whole quantity, e.g. three copies of one workbook.
 * @throws MoneyError if quantity is not a non-negative integer.
 */
export function multiply(amount: Money, quantity: number): Money {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new MoneyError(
      `Quantity must be a non-negative whole number, received ${quantity}`,
    );
  }
  return money(amount.amountCents * quantity, amount.currency);
}

/** True when the amount is below zero. */
export function isNegative(amount: Money): boolean {
  return amount.amountCents < 0;
}

/** Clamps a negative amount to zero, so a discount can never owe the buyer. */
export function clampToZero(amount: Money): Money {
  return amount.amountCents < 0 ? zero(amount.currency) : amount;
}

/**
 * The discount produced by taking `percent` off `amount`.
 *
 * Rounded half away from zero, so a 35% discount on $87.00 gives $30.45
 * rather than a fraction of a cent that would later be truncated silently.
 *
 * @throws MoneyError if percent is outside 0–100.
 */
export function percentOff(amount: Money, percent: number): Money {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new MoneyError(
      `Percent must be between 0 and 100, received ${percent}`,
    );
  }
  const discount = roundHalfAwayFromZero((amount.amountCents * percent) / 100);
  return money(discount, amount.currency);
}

/** `amount` after `percent` has been taken off it. */
export function applyPercentOff(amount: Money, percent: number): Money {
  return subtract(amount, percentOff(amount, percent));
}

/** `amount` after a fixed discount, never going below zero. */
export function applyFixedOff(amount: Money, discount: Money): Money {
  return clampToZero(subtract(amount, discount));
}

/**
 * Splits an amount across parts in the given ratios, losing no cents.
 *
 * Needed whenever a basket-level discount has to be attributed back to each
 * line (for refunds and reporting). Dividing each line separately and
 * rounding leaves a stray cent; this hands any remainder out one cent at a
 * time, largest ratio first, so the parts always add back to the whole.
 *
 * @throws MoneyError if ratios are empty, negative, or sum to zero.
 */
export function allocate(amount: Money, ratios: readonly number[]): Money[] {
  if (ratios.length === 0) {
    throw new MoneyError('Cannot allocate across zero parts');
  }
  if (ratios.some((r) => r < 0 || !Number.isFinite(r))) {
    throw new MoneyError('Ratios must be finite and non-negative');
  }
  const totalRatio = ratios.reduce((acc, r) => acc + r, 0);
  if (totalRatio === 0) {
    throw new MoneyError('Ratios must not all be zero');
  }

  const shares = ratios.map((r) =>
    Math.floor((amount.amountCents * r) / totalRatio),
  );
  let remainder = amount.amountCents - shares.reduce((acc, s) => acc + s, 0);

  // Hand out the leftover cents to the largest ratios first.
  const order = ratios
    .map((r, index) => ({ r, index }))
    .sort((a, b) => b.r - a.r);

  for (const { index } of order) {
    if (remainder === 0) break;
    const step = remainder > 0 ? 1 : -1;
    shares[index] = (shares[index] ?? 0) + step;
    remainder -= step;
  }

  return shares.map((cents) => money(cents, amount.currency));
}

/**
 * Formats for display, e.g. "$29.00". Display only — never parse this back.
 */
export function format(amount: Money, locale = 'en-US'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: amount.currency,
  }).format(amount.amountCents / 100);
}

/**
 * Turns a human-typed price such as "29", "29.5" or "$1,234.56" into Money.
 * Used by the admin product form, which is the only place a person types a
 * price. Everything else reads cents from the database.
 *
 * @throws MoneyError if the text is not a price, or has more than 2 decimals.
 */
export function parseAmount(input: string, currency: Currency = 'USD'): Money {
  const cleaned = input.trim().replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new MoneyError(`Not a valid price: "${input}"`);
  }
  const [whole = '0', fraction = ''] = cleaned.split('.');
  const negative = whole.startsWith('-');
  const wholeCents = Number(whole) * 100;
  const fractionCents = Number(fraction.padEnd(2, '0') || '0');
  return money(
    negative ? wholeCents - fractionCents : wholeCents + fractionCents,
    currency,
  );
}

/**
 * Formats a raw cents-and-currency pair for display, e.g. "$29.00".
 *
 * `format` above takes `Money`, and `money()` only accepts the currencies
 * this shop actually prices in. Stored rows are not so constrained: an
 * order row keeps the currency it was CHARGED in, and that is history. If
 * the shop ever sells in euros and later stops, those old orders must
 * still render, so a function that reads a stored row cannot be allowed to
 * throw on an unexpected currency.
 *
 * So this is deliberately more forgiving than `format`: a known currency
 * goes through `Money` and gets a proper symbol, and anything else falls
 * back to "12.34 EUR" rather than failing. Display only.
 */
export function formatCents(cents: number, currency: string): string {
  if (currency.toUpperCase() !== 'USD') {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }

  return format(money(cents));
}
