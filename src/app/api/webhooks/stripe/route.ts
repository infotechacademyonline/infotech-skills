/**
 * route.ts (/api/webhooks/stripe)
 * Where Stripe tells us a payment happened.
 * Called by: Stripe, and nobody else who matters.
 *
 * The status code is an INSTRUCTION, not a description
 * ---------------------------------------------------
 * Stripe retries anything that is not 2xx, with backoff, for up to three
 * days, and disables an endpoint that keeps failing. So each status here
 * is chosen for what it makes Stripe DO next:
 *
 *   200  stop. Either we handled it, or we never will.
 *   400  stop, and this was not us. Only for a bad signature: a payload
 *        we cannot authenticate will not authenticate on the tenth try
 *        either, and retrying it is pure noise.
 *   503  try again. The event is genuine and we could not finish - the
 *        order has not caught up yet, or the database blinked.
 *
 * The mistake worth avoiding is answering 500 to events we simply do not
 * care about. Stripe sends whatever the endpoint is subscribed to; a
 * non-2xx for an uninteresting type gets that event retried for days and
 * can take the endpoint down with it, carrying the payments we DO care
 * about along.
 *
 * Verify before parsing, always
 * -----------------------------
 * `request.text()` gives the raw body exactly as sent. That matters: the
 * signature covers those precise bytes, so parsing to JSON and handing an
 * object to the verifier would break a perfectly genuine payload - key
 * order and number formatting do not survive the round trip. Nothing in
 * this file reads the body as data until the signature has held.
 */
import {
  SignatureError,
  stripeVerifier,
  webhooks,
  webhooksAreConfigured,
} from '@/features/webhooks/server';

/* Never cached, never prerendered. A cached webhook is not a webhook. */
export const dynamic = 'force-dynamic';

/*
 * Answers are deliberately terse and say nothing about our internals. The
 * only reader that matters is Stripe's retry logic, which looks at the
 * status; anyone else reaching this URL should learn nothing from it.
 */
function reply(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!webhooksAreConfigured()) {
    /*
     * 503 rather than 404. A deployment missing its webhook secret is
     * temporarily unable to do this, not permanently without the feature,
     * and Stripe retrying while someone fixes the configuration is the
     * behaviour that loses the fewest payments.
     */
    return reply(503, 'webhooks are not configured');
  }

  const signature = request.headers.get('stripe-signature');

  if (!signature) {
    return reply(400, 'missing signature');
  }

  const payload = await request.text();

  let event: Awaited<ReturnType<ReturnType<typeof stripeVerifier>['verify']>>;

  try {
    event = await stripeVerifier().verify(payload, signature);
  } catch (error) {
    if (error instanceof SignatureError) {
      /*
       * The log line names the error TYPE and never the payload. An
       * unverified body is attacker-controlled and may also contain a real
       * customer's email, so writing it to a log is both a security and a
       * privacy decision - and the wrong one in each direction.
       */
      console.warn('[stripe-webhook] rejected an unverifiable delivery');
      return reply(400, 'invalid signature');
    }
    throw error;
  }

  try {
    const outcome = await webhooks().handle(event);

    if (outcome.status === 'retry') {
      console.warn(
        `[stripe-webhook] ${event.type} ${event.id} deferred: ${outcome.detail}`,
      );
      return reply(503, 'not ready, please retry');
    }

    /*
     * `ignored` is logged, `handled` is not, and the asymmetry is the
     * point.
     *
     * A success needs no console line: `webhook_events` already records
     * every delivery with its type and the moment it finished, which is a
     * better audit trail than a log that rotates away. But there are two
     * ways to reach `ignored` - an event type we do not handle, which is
     * routine, and an AMOUNT MISMATCH, which is the sound of something
     * seriously wrong with a payment. Since this code cannot tell a
     * caller which, it treats the pair as the worse of the two.
     *
     * Warn rather than info because this project allows only `warn` and
     * `error` through Biome's `noConsole` rule - a deliberate house rule
     * that the console is for things wanting a human, and everything else
     * belongs in a table.
     */
    if (outcome.status === 'ignored') {
      console.warn(
        `[stripe-webhook] ${event.type} ${event.id} ignored: ${outcome.detail}`,
      );
    }

    return reply(200, outcome.status);
  } catch (error) {
    /*
     * An unexpected failure, so ask for the event again. The handler
     * records the reason against the event row before rethrowing, which
     * is what makes a later sweep able to explain itself.
     */
    console.error(
      `[stripe-webhook] ${event.type} ${event.id} failed:`,
      error instanceof Error ? error.message : error,
    );
    return reply(503, 'temporary failure, please retry');
  }
}
