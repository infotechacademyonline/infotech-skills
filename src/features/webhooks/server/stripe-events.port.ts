/**
 * stripe-events.port.ts
 * What the webhook service needs from Stripe, and nothing more.
 * Called by: webhooks.service.ts, its tests, and the real verifier.
 *
 * Same reasoning as the checkout feature's payments port. The interesting
 * rules here - does the signature hold, have we seen this before, does the
 * amount match what we recorded - have nothing to do with Stripe's SDK,
 * and testing them through it would mean either real network calls or a
 * mock imitating somebody else's object graph.
 *
 * The one addition worth noting is that verification is behind the port
 * too. A test can therefore make the verifier REFUSE, which is the single
 * most important branch in this feature and the hardest to reach any
 * other way: forging a valid Stripe signature in a unit test would mean
 * reimplementing their HMAC scheme, and forging an invalid one proves
 * nothing unless the real verifier is what rejects it.
 */

/** A Stripe event, reduced to what we read. */
export interface StripeEvent {
  /** `evt_...`. The idempotency key for the whole delivery. */
  id: string;
  /** e.g. `checkout.session.completed`. */
  type: string;
  data: { object: Record<string, unknown> };
}

/** Thrown by a verifier when a payload is not genuinely from Stripe. */
export class SignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignatureError';
  }
}

export interface EventVerifier {
  /**
   * Turn a raw body and a signature header into a trusted event.
   *
   * Takes the payload as a STRING, not a parsed object, and that is not a
   * convenience: Stripe signs the exact bytes it sent. Parsing to JSON and
   * re-serialising changes key order, whitespace and number formatting,
   * and the signature then fails for a payload that was perfectly genuine.
   * Verify first, parse second - never the other way round.
   */
  verify(payload: string, signature: string): Promise<StripeEvent>;
}
