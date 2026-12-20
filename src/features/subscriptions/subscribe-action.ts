'use server';

/**
 * subscribe-action.ts
 * Starting a membership from the pricing page.
 * Called by: the Subscribe button on /pricing.
 *
 * Mirrors the sale path: the server decides the price, Stripe is told
 * the figure, and the browser is sent to Stripe. Nothing the browser
 * posts says what anything costs - a form that posted an amount would
 * be a form somebody could edit.
 */

import { redirect } from 'next/navigation';
import { getDb } from '@/db';
import { createPlansRepository } from '@/features/admin/server/plans';
import { getCurrentUser } from '@/features/auth/server/session';
import { paymentsAreConfigured } from '@/features/checkout/server';
import { getStripe } from '@/features/checkout/server/stripe';
import { createStripeGateway } from '@/features/checkout/server/stripe.gateway';
import { createSubscriptionsRepository } from '@/features/subscriptions/server/subscriptions.repository';
import { env } from '@/lib/env';

export interface SubscribeState {
  error?: string;
}

export async function subscribeAction(
  _previous: SubscribeState,
  formData: FormData,
): Promise<SubscribeState> {
  const slug = String(formData.get('planSlug') ?? '').trim();
  if (!slug) return { error: 'Which plan? That one was not sent.' };

  const user = await getCurrentUser();
  if (!user) {
    /*
     * Sent to sign in rather than refused. A membership needs an
     * account to attach to, and bouncing somebody to a dead end at
     * the moment they decided to pay is a way to lose the sale.
     */
    redirect(`/sign-in?next=${encodeURIComponent('/pricing')}`);
  }

  const db = getDb();
  const subscriptions = createSubscriptionsRepository(db);

  /*
   * Already a member: send them to the account page instead of
   * starting a second subscription. The database would refuse the
   * second one anyway - subscriptions_one_live_per_user_idx - but
   * that refusal would arrive after Stripe had taken a payment.
   */
  const existing = await subscriptions.getLiveForUser(user.id);
  if (existing) {
    return { error: 'You are already a member.' };
  }

  const plan = (await createPlansRepository(db).listActive()).find(
    (candidate) => candidate.slug === slug,
  );

  /* Not on sale, or priceless. Either way there is nothing to charge. */
  if (!plan || plan.amountCents === null) {
    return { error: 'That plan is not available.' };
  }

  /*
   * Asked here rather than assumed, for the same reason the sale path
   * asks: a deployment with no Stripe key should say so plainly, not
   * throw a configuration error at somebody mid-purchase.
   */
  if (!paymentsAreConfigured()) {
    return { error: 'Payments are not set up yet.' };
  }

  const session = await createStripeGateway(
    getStripe,
  ).createSubscriptionSession({
    planId: plan.id,
    userId: user.id,
    planName: `${plan.name} membership`,
    amountCents: plan.amountCents,
    currency: plan.currency,
    interval: plan.interval,
    /* From the signed-in account, never from the form. */
    email: user.email,
    /*
     * The library, not a bespoke "thanks" page. By the time Stripe
     * redirects, the webhook has usually granted access already, so
     * the most useful thing to show is the catalogue they can now
     * read. If the webhook is a second behind, the library is also the
     * page they will refresh.
     */
    successUrl: `${env.NEXT_PUBLIC_SITE_URL}/account/library?welcome=member`,
    cancelUrl: `${env.NEXT_PUBLIC_SITE_URL}/pricing`,
  });

  redirect(session.url);
}
