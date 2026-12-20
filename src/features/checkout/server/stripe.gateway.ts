import 'server-only';

/**
 * stripe.gateway.ts
 * The port, implemented against Stripe Checkout.
 * Called by: server.ts, which wires it into the checkout service.
 *
 * The only file in this feature that knows the word "Stripe" in anger.
 * Everything above it speaks the vocabulary in payments.port.ts, so
 * swapping provider, or adding a second one for a region Stripe does not
 * serve, is a new file beside this one rather than an edit spread through
 * the service.
 *
 * Why HOSTED Checkout rather than card fields on our own page
 * -----------------------------------------------------------
 * Stripe offers both. Hosted Checkout redirects the customer to a page on
 * checkout.stripe.com; Elements embeds Stripe-owned iframes in a page of
 * ours. We take the redirect, for three reasons:
 *
 *   PCI scope. Card numbers are typed on Stripe's domain, into Stripe's
 *   page. Our servers never see them, never log them, and cannot leak them,
 *   which keeps us in the smallest PCI questionnaire there is (SAQ A). With
 *   Elements the iframes are still Stripe's, but our page hosts them, and
 *   the surrounding JavaScript becomes in-scope.
 *
 *   It is somebody else's job. Hosted Checkout already does 3-D Secure,
 *   wallets, address collection, 30-odd languages, retries on a declined
 *   card and accessibility. All of that is work we would otherwise do
 *   badly.
 *
 *   It fails better. If our app is down, the payment page still loads.
 *
 * The cost is a redirect away from our domain, which we judged acceptable
 * for a shop selling workbooks. A subscription upgrade flow inside the
 * member area (3.5) may well want Elements instead; this file is where
 * that decision would be revisited.
 */
import type Stripe from 'stripe';
import type {
  CheckoutSession,
  CheckoutSessionRequest,
  PaymentGateway,
  RefundRequest,
  RefundResult,
  SubscriptionSessionRequest,
} from './payments.port';

/**
 * @param getClient Called on each request rather than taking a client
 * directly, so that constructing the gateway never constructs Stripe.
 * `getStripe()` throws when no key is set, and this feature has to be
 * assemblable on a machine with no Stripe account - the service refuses
 * with ISK-CHK-503 long before anything here runs. A thunk keeps the
 * "unconfigured" branch cheap and keeps the throw at the point of use,
 * where the error message is about the call being made.
 */
export function createStripeGateway(getClient: () => Stripe): PaymentGateway {
  return {
    /**
     * Give the money back.
     *
     * No `reason` is sent. Stripe's three values - duplicate,
     * fraudulent, requested_by_customer - rarely fit, and the real
     * reason belongs in our audit log where it can be a sentence and is
     * attached to the person who decided it.
     *
     * Nothing here touches the order or the customer's access. Stripe
     * answers this call and then sends `charge.refunded`, which the
     * webhook already handles: it moves the order to refunded and
     * revokes the grants. Doing it twice, in two places, is how a refund
     * taken in the Stripe dashboard starts behaving differently from one
     * taken in our own panel.
     */
    async refund(request: RefundRequest): Promise<RefundResult> {
      const stripe = getClient();

      const refund = await stripe.refunds.create(
        {
          payment_intent: request.paymentIntentId,
          ...(request.amountCents === undefined
            ? {}
            : { amount: request.amountCents }),
        },
        {
          /*
           * The amount is part of the key so a later partial refund is not
           * mistaken for the first one. A double-clicked button or retried
           * Server Action still replays the same provider request.
           */
          idempotencyKey:
            request.amountCents === undefined
              ? `refund:${request.orderId}`
              : `refund:${request.orderId}:${request.amountCents}`,
        },
      );

      return {
        id: refund.id,
        amountCents: refund.amount,
        status: refund.status ?? 'unknown',
      };
    },

    async createSubscriptionSession(
      request: SubscriptionSessionRequest,
    ): Promise<CheckoutSession> {
      const stripe = getClient();

      const session = await stripe.checkout.sessions.create(
        {
          mode: 'subscription',

          /*
           * price_data again, with a `recurring` clause, rather than a
           * Stripe Price id - the same decision the sale path makes and
           * for the same reason. Mirroring plan prices into Stripe would
           * put the figure in two places, and the day they disagree a
           * member is charged one amount while our table reports
           * another. This way `prices` stays the only answer to "what
           * does membership cost", and Stripe is told the figure when
           * somebody subscribes.
           *
           * The consequence is that the subscription Stripe creates
           * points at an ad-hoc price we have no id for, so nothing
           * downstream can map a price back to a plan. The metadata
           * below is how the webhook finds its way home instead.
           */
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: request.currency.toLowerCase(),
                unit_amount: request.amountCents,
                recurring: { interval: request.interval },
                product_data: { name: request.planName },
              },
            },
          ],

          customer_email: request.email,

          /*
           * On the SUBSCRIPTION, not just the session.
           *
           * This is the part that matters. A session's metadata is
           * visible on checkout.session.completed and nowhere else,
           * while every later event - renewed, cancelled, payment
           * failed - is about the Subscription and carries only what is
           * on the Subscription. Without this, the first event could be
           * matched to a plan and a person, and every subsequent one
           * would arrive about a subscription we could not place.
           *
           * The webhook does not trust these as authorisation. They say
           * which plan and which account, both of which are then looked
           * up; a forged value buys nothing, and an unknown one is
           * refused.
           */
          subscription_data: {
            metadata: { planId: request.planId, userId: request.userId },
          },

          client_reference_id: request.userId,
          metadata: { planId: request.planId, userId: request.userId },

          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
        },
        {
          /*
           * One in-flight subscription attempt per person and plan.
           *
           * Narrower than it looks: Stripe expires an unused session
           * after 24 hours, and this key only collapses repeats of the
           * SAME plan by the SAME person. A double-clicked Subscribe
           * button therefore produces one session rather than two - and
           * two would be two memberships, billed monthly, for one
           * person who meant to buy one.
           */
          idempotencyKey: `subscribe:${request.userId}:${request.planId}`,
        },
      );

      if (!session.url) {
        throw new Error('Stripe returned a subscription session with no url');
      }
      return { id: session.id, url: session.url };
    },

    async createCheckoutSession(
      request: CheckoutSessionRequest,
    ): Promise<CheckoutSession> {
      const stripe = getClient();

      const session = await stripe.checkout.sessions.create(
        {
          /* One-time payment. 'subscription' is 3.5's problem. */
          mode: 'payment',

          /*
           * Prices are sent as `price_data`, not as a Stripe price id.
           *
           * We could mirror every price into Stripe and send ids instead.
           * We deliberately do not: that makes two systems hold the same
           * number, and the day they disagree the customer is charged one
           * amount while our ledger records another. Our `prices` table is
           * the single source of truth, and Stripe is told the figure for
           * this one sale.
           *
           * The trade-off is real and worth knowing: Stripe's dashboard
           * then has no product catalogue to report on, so revenue-by-
           * product has to come from our own tables. We would rather own
           * that query than own a sync job.
           */
          line_items: request.lines.map((line) => ({
            quantity: line.quantity,
            price_data: {
              currency: request.currency.toLowerCase(),
              unit_amount: line.unitAmountCents,
              product_data: { name: line.name },
            },
          })),

          /*
           * Pre-fills the email box, and is where Stripe sends its receipt.
           * Taken from the order, which took it from the signed-in account -
           * not from anything the browser posted.
           */
          customer_email: request.email,

          /*
           * Two copies of the same id, on purpose, because they come back
           * on different objects:
           *
           *   client_reference_id  rides on the Session, and is the
           *                        reconciliation handle Stripe shows in
           *                        the dashboard.
           *   metadata.orderId     also on the Session, and is what 3.3's
           *                        webhook reads.
           *
           * The webhook does not actually trust either one as a way to find
           * the order - it looks the order up by session id, which it gets
           * from the verified event, so a forged metadata field buys an
           * attacker nothing. These are for humans and for reconciliation.
           */
          client_reference_id: request.orderId,
          metadata: { orderId: request.orderId },

          /*
           * And once more onto the PaymentIntent. Refunds and disputes
           * arrive as events about a PaymentIntent, which has no memory of
           * the Session that created it. Without this, a dispute six weeks
           * from now would be an amount with no order attached.
           */
          payment_intent_data: {
            metadata: { orderId: request.orderId },
          },

          success_url: request.successUrl,
          cancel_url: request.cancelUrl,
        },
        {
          /*
           * Our order id as the idempotency key.
           *
           * It is a natural one: an order gets exactly one payment page.
           * So a double-clicked Buy button, a retried Server Action or a
           * browser that resent the POST all produce ONE Stripe session -
           * Stripe replays the first response instead of creating another.
           *
           * Without it, an impatient customer can end up with two sessions
           * for one order, pay on both, and leave us holding two charges
           * and an awkward refund. The fix costs one line because the
           * identifier already exists.
           */
          idempotencyKey: `checkout:${request.orderId}`,
        },
      );

      /*
       * Stripe types `url` as nullable, and it genuinely is null for
       * embedded (ui_mode: 'embedded') sessions. We ask for the hosted
       * page, so a null here means Stripe changed its mind about what we
       * asked for - which we would much rather hear about now, as a loud
       * failure before the customer moves, than by redirecting a person to
       * the string "null".
       */
      if (!session.url) {
        throw new Error(
          `Stripe created session ${session.id} without a redirect URL.`,
        );
      }

      return { id: session.id, url: session.url };
    },
  };
}
