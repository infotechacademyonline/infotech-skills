'use client';

/**
 * subscribe-button.tsx
 * The Subscribe button on the pricing page.
 * Used by: /pricing.
 *
 * A client component for one reason: it needs to show that something
 * is happening between the click and Stripe's page loading. That gap
 * is a round trip to our server and then a redirect, which on a slow
 * connection is long enough for somebody to click again - and a second
 * click on a payment button is how people end up with two
 * subscriptions. Stripe's idempotency key is the real guard; this is
 * the one the customer can see.
 */

import { useActionState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import {
  type SubscribeState,
  subscribeAction,
} from '@/features/subscriptions/subscribe-action';

export function SubscribeButton({
  planSlug,
  label,
}: {
  planSlug: string;
  label: string;
}) {
  const [state, action, pending] = useActionState<SubscribeState, FormData>(
    subscribeAction,
    {},
  );

  return (
    <form action={action} className="w-full">
      <input type="hidden" name="planSlug" value={planSlug} />
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses('primary', 'default', 'w-full', 'pill')}
      >
        {pending ? 'Taking you to Stripe…' : label}
      </button>
      {state.error ? (
        <p className="text-danger mt-2 text-center text-xs font-medium">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
