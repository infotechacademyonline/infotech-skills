/**
 * pricing/page.tsx
 * The honest comparison between owning a product and future membership plans.
 *
 * Membership billing is intentionally labelled as coming soon until Stripe
 * subscription webhooks and the customer billing portal are implemented.
 */

import { Check, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { buttonClasses } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'Choose how you want to learn with Infotech Skills.',
};
export const dynamic = 'force-dynamic';

const tiers = [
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
    href: '/shop',
    featured: true,
  },
  {
    name: 'Monthly member',
    price: '$15 / month',
    detail: 'Read the catalogue online while your membership is active.',
    features: [
      'Secure web reader',
      'Bookmarks and progress',
      'Member pricing on ownership',
    ],
    action: 'Coming soon',
    href: null,
    featured: false,
  },
  {
    name: 'Annual member',
    price: '$120 / year',
    detail: 'The best value for a full year of online learning.',
    features: [
      'Everything in monthly',
      'Early access to new products',
      'One simple annual payment',
    ],
    action: 'Coming soon',
    href: null,
    featured: false,
  },
] as const;

export default function PricingPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
      <section className="max-w-3xl">
        <p className="text-accent text-xs font-semibold tracking-[0.18em] uppercase">
          Simple plans
        </p>
        <h1 className="font-display text-fg mt-2 text-4xl font-extrabold tracking-tight sm:text-5xl">
          Choose your way to learn.
        </h1>
        <p className="text-fg-muted mt-4 text-lg leading-relaxed">
          Buy a resource to keep, or join the membership when you want the whole
          catalogue in the reader. No surprise tiers, no clutter.
        </p>
      </section>

      <section className="mt-10 grid gap-4 lg:grid-cols-3" aria-label="Plans">
        {tiers.map((tier) => (
          <Card
            key={tier.name}
            className={
              tier.featured
                ? 'border-accent ring-accent/20 relative flex flex-col gap-6 p-6 ring-2'
                : 'flex flex-col gap-6 p-6'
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
            {tier.href ? (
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

      <Card className="bg-navy-900 text-on-navy mt-10 p-6 sm:p-8">
        <p className="text-on-navy-subtle text-xs font-semibold tracking-[0.18em] uppercase">
          What happens next
        </p>
        <h2 className="mt-2 text-2xl font-semibold">
          Start with one product today.
        </h2>
        <p className="text-on-navy-muted mt-2 max-w-2xl text-sm leading-relaxed">
          Membership billing is being prepared with the same care as checkout:
          clear renewal dates, cancellation controls, and webhook-backed access
          changes before it is opened to customers.
        </p>
      </Card>
    </main>
  );
}
