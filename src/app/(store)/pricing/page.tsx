/**
 * pricing/page.tsx
 * The honest comparison between owning a product and future membership plans.
 *
 * Both the prices and the Subscribe buttons are real: the prices come
 * from the plans table, so what this page quotes is what Settings says
 * the store charges, and the buttons start a Stripe subscription whose
 * lifecycle events grant and revoke membership access.
 *
 * What is NOT built is self-service cancellation - no billing portal
 * link yet - so the copy below says to email, which is true.
 */

import { Check, Minus, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { getDb } from '@/db';
import {
  createPlansRepository,
  formatAmount,
  type PlanSummary,
} from '@/features/admin/server/plans';
import { SubscribeButton } from '@/features/subscriptions/components/subscribe-button';

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'Choose how you want to learn with Infotech Skills.',
};
export const dynamic = 'force-dynamic';

/**
 * The membership tiers, built from the plans that are actually on
 * sale.
 *
 * These used to be hard-coded "$15 / month" and "$120 / year". The
 * figures were right, but nothing kept them right: changing a price
 * meant editing this file and deploying, and until somebody did, the
 * storefront quoted a number the store no longer charged.
 *
 * A plan taken off sale disappears from here rather than showing as
 * unavailable, which is what "off sale" means on the Settings screen
 * it is switched from.
 */
function membershipTiers(plans: PlanSummary[]) {
  const copy = {
    monthly: {
      name: 'Monthly member',
      detail: 'Read the catalogue online while your membership is active.',
      features: [
        'Secure web reader',
        'Bookmarks and progress',
        'Member pricing on ownership',
      ],
      featured: true,
    },
    yearly: {
      name: 'Annual member',
      detail: 'The best value for a full year of online learning.',
      features: [
        'Everything in monthly',
        'Early access to new products',
        'One simple annual payment',
      ],
      featured: false,
    },
  } as const;

  return plans.flatMap((plan) => {
    const text = copy[plan.slug as keyof typeof copy];
    /* A plan nobody wrote copy for is left out rather than rendered
       half-blank. */
    if (!text || plan.amountCents === null) return [];

    return [
      {
        ...text,
        detail: plan.tagline ?? text.detail,
        price: `${formatAmount(plan.amountCents, plan.currency)} / ${plan.interval}`,
        action: `Subscribe ${plan.interval === 'month' ? 'monthly' : 'yearly'}`,
        href: null as string | null,
        /* Rendered as a Subscribe button rather than a link: starting
           a membership is a POST to our server, not a navigation. */
        subscribeSlug: plan.slug as string | null,
      },
    ];
  });
}

const ownTier = [
  {
    name: 'Buy once',
    price: 'From $14',
    detail: 'Own the product and keep access to your downloads.',
    features: [
      'Stamped PDF download',
      'Read online in your library',
      'Future editions stay yours',
    ],
    action: 'Browse products',
    href: '/shop' as string | null,
    subscribeSlug: null as string | null,
    featured: false,
  },
];

export default async function PricingPage() {
  const plans = await createPlansRepository(getDb()).listActive();
  const tiers = [...ownTier, ...membershipTiers(plans)];

  return (
    <main className="bg-bg-sunken min-h-full">
      <section className="bg-navy-900 text-on-navy relative isolate overflow-hidden">
        <div
          aria-hidden
          className="isk-grid-bg absolute inset-0 -z-10 opacity-60"
        />
        <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
          <p className="text-cobalt-300 text-xs font-bold tracking-[0.2em] uppercase">
            Pricing
          </p>
          <h1 className="font-display mt-3 max-w-4xl text-5xl font-extrabold tracking-tight sm:text-7xl">
            Own it, or read them all.
          </h1>
          <p className="text-on-navy-muted mt-5 max-w-2xl text-lg leading-relaxed">
            Buy a product to download and keep, or join when you want online
            reading across the catalogue. Mix both whenever you like.
          </p>
        </div>
      </section>

      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:py-16">
        <section className="max-w-3xl">
          <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
            Choose your plan
          </p>
          <h2 className="font-display text-fg mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            A clear way to start.
          </h2>
        </section>

        <section className="mt-8 grid gap-4 lg:grid-cols-3" aria-label="Plans">
          {tiers.map((tier) => (
            <Card
              key={tier.name}
              className={
                tier.featured
                  ? 'border-accent bg-bg-raised ring-accent/20 relative flex flex-col gap-6 rounded-3xl border p-6 shadow-lg ring-2'
                  : 'border-border-default bg-bg-raised flex flex-col gap-6 rounded-3xl border p-6 shadow-sm'
              }
            >
              {tier.featured && (
                <span className="bg-accent text-fg-on-accent absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold">
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  Most flexible
                </span>
              )}
              <div>
                <h2 className="text-fg text-xl font-semibold">{tier.name}</h2>
                <p className="text-accent mt-3 text-3xl font-extrabold">
                  {tier.price}
                </p>
                <p className="text-fg-muted mt-3 text-sm leading-relaxed">
                  {tier.detail}
                </p>
              </div>
              <ul className="text-fg-muted flex flex-1 list-none flex-col gap-3 p-0 text-sm">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check
                      className="text-success mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              {tier.subscribeSlug ? (
                <SubscribeButton
                  planSlug={tier.subscribeSlug}
                  label={tier.action}
                />
              ) : tier.href ? (
                <Link
                  href={tier.href}
                  className={buttonClasses(
                    'primary',
                    'default',
                    'w-full',
                    'pill',
                  )}
                >
                  {tier.action}
                </Link>
              ) : (
                <span className="border-border-default text-fg-muted rounded-full border px-4 py-2.5 text-center text-sm font-medium">
                  {tier.action}
                </span>
              )}
            </Card>
          ))}
        </section>

        <Card className="bg-navy-900 text-on-navy mt-10 rounded-3xl p-6 sm:p-8">
          <p className="text-on-navy-subtle text-xs font-semibold tracking-[0.18em] uppercase">
            What happens next
          </p>
          <h2 className="mt-2 text-2xl font-semibold">
            Start with one product today.
          </h2>
          <p className="text-on-navy-muted mt-2 max-w-2xl text-sm leading-relaxed">
            Or become a member and read the whole catalogue online. Renewals,
            failed payments and cancellations all reach your access
            automatically; to cancel, email us and it stops at the end of the
            period you have paid for.
          </p>
        </Card>

        <section className="border-border-default bg-bg-raised mt-10 rounded-3xl border p-6 shadow-sm sm:p-8">
          <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
            Side by side
          </p>
          <h2 className="font-display mt-2 text-2xl font-bold">
            What changes between plans?
          </h2>
          <div className="mt-6 overflow-x-auto">
            <table className="text-fg-muted w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-border-default border-b">
                  <th className="py-3 pr-4 font-semibold">Access</th>
                  <th className="px-3 py-3 font-semibold">Free</th>
                  <th className="px-3 py-3 font-semibold">Buy once</th>
                  <th className="px-3 py-3 font-semibold">Member</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Download and print', false, true, false],
                  ['Read online', true, true, true],
                  ['Answer sheet where offered', false, true, false],
                  ['Free updates for owners', false, true, false],
                  ['Bookmarks and progress', false, false, true],
                ].map(([label, free, owned, member]) => (
                  <tr
                    key={String(label)}
                    className="border-border-default border-b last:border-0"
                  >
                    <th className="py-3 pr-4 font-medium">{label}</th>
                    {[
                      { key: 'free', included: free },
                      { key: 'owned', included: owned },
                      { key: 'member', included: member },
                    ].map(({ key, included }) => (
                      <td key={key} className="px-3 py-3">
                        {included ? (
                          <Check
                            className="text-success size-4"
                            aria-label="Included"
                          />
                        ) : (
                          <Minus
                            className="text-fg-subtle size-4"
                            aria-label="Not included"
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mt-10 grid gap-4 lg:grid-cols-[0.7fr_1.3fr]">
          <div>
            <p className="text-accent text-xs font-bold tracking-[0.18em] uppercase">
              Questions
            </p>
            <h2 className="font-display mt-2 text-3xl font-extrabold">
              Fair by design.
            </h2>
            <p className="text-fg-muted mt-2 text-sm">
              What you buy stays yours, even if your membership ends.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm" open>
              <summary className="font-semibold">
                Can I switch between plans?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                Email us and we will move you. Cancelling leaves you reading
                until the period you have paid for runs out, and purchased
                products remain in your library either way.
              </p>
            </details>
            <details className="bg-bg-raised rounded-2xl p-5 shadow-sm">
              <summary className="font-semibold">
                Can members download products?
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                Membership is online reading only. Buy a product when you want
                to download and print it.
              </p>
            </details>
          </div>
        </section>
      </div>
    </main>
  );
}
