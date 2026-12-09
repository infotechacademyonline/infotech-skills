import 'server-only';

/**
 * stripe-verifier.ts
 * The port, implemented against Stripe's signature scheme.
 * Called by: server.ts, which wires it into the route handler.
 *
 * Stripe signs the exact bytes it sends, with a shared secret, and stamps
 * the signature with a timestamp. Checking it answers two questions at
 * once: this really came from Stripe, and it is not a replay of something
 * captured an hour ago.
 *
 * Without this check the endpoint is a public URL that grants access to
 * workbooks on request - anybody who guesses the path could POST a
 * `checkout.session.completed` naming any order. It is the single most
 * important line in the feature.
 */
import type Stripe from 'stripe';
import {
  type EventVerifier,
  SignatureError,
  type StripeEvent,
} from './stripe-events.port';

/*
 * How much clock skew to tolerate, in seconds. Stripe's default is 300.
 *
 * Kept explicit because it is a security parameter, not a detail: it is
 * the window in which a captured, genuine payload could be replayed. Five
 * minutes is Stripe's recommendation and is comfortably more than the
 * drift of an NTP-synced server; raising it to "fix" an intermittent
 * failure would be trading a real guarantee for a symptom.
 */
const TOLERANCE_SECONDS = 300;

export function createStripeVerifier(
  getClient: () => Stripe,
  secret: string,
): EventVerifier {
  return {
    async verify(payload: string, signature: string): Promise<StripeEvent> {
      let event: Stripe.Event;

      try {
        /*
         * `constructEventAsync`, not `constructEvent`. The async form uses
         * the Web Crypto API, which exists in every runtime this might end
         * up in - Node today, and an edge runtime if this route is ever
         * moved there. The synchronous version depends on Node's crypto
         * module and would fail there, at the worst possible moment: a
         * payment endpoint that throws on every delivery.
         */
        event = await getClient().webhooks.constructEventAsync(
          payload,
          signature,
          secret,
          TOLERANCE_SECONDS,
        );
      } catch (error) {
        /*
         * Deliberately NOT passing the original message through. Stripe's
         * errors here are helpful to us and also describe our own
         * verification state ("No signatures found matching the expected
         * signature for payload"), and this message may end up in a
         * response body. The detail belongs in logs, not in an answer to
         * whoever just sent an invalid signature.
         */
        throw new SignatureError(
          `Stripe signature verification failed: ${
            error instanceof Error ? error.name : 'unknown error'
          }`,
        );
      }

      return {
        id: event.id,
        type: event.type,
        data: {
          object: event.data.object as unknown as Record<string, unknown>,
        },
      };
    },
  };
}
