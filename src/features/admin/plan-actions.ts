'use server';

/**
 * plan-actions.ts
 * Setting a membership plan's price, and taking a plan on or off sale.
 * Called by: the Membership section of the Settings screen.
 *
 * Admin and above, like the rest of Settings, and for a sharper reason
 * here: this is the only screen in the panel where a staff member sets
 * a figure the store will charge people every month.
 *
 * Both actions are audited. Changing what a subscription costs is the
 * kind of thing somebody has to be able to answer for later, and the
 * entry records the old amount as well as the new one so the log reads
 * as a change rather than an assertion.
 */

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { audit } from '@/features/audit/server';
import type { AdminFormState } from './actions';
import { requireAdmin } from './server/guard';
import { createPlansRepository, formatAmount } from './server/plans';

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Money in cents, parsed from what somebody typed.
 *
 * Rounds after multiplying, because 15.1 * 100 is 1509.999… in binary
 * floating point - the same trap the workbook form has, and the same
 * fix. Getting it wrong here charges every member a penny less, every
 * month, for ever.
 */
function cents(value: string): number | null {
  const amount = Number(value.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100);
}

export async function setPlanPriceAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireAdmin();

  const planId = text(formData.get('planId'));
  const amountCents = cents(text(formData.get('amount')));

  if (!planId) return { error: 'Which plan? That one was not sent.' };
  if (amountCents === null) {
    return { error: 'That price is not a number.' };
  }
  if (amountCents === 0) {
    /*
     * Not a validation nicety. A zero-amount recurring price is a
     * subscription that bills nothing for ever, which is far more
     * likely to be a typo than an intention.
     */
    return {
      error: 'A membership cannot cost nothing. Take it off sale instead.',
    };
  }
  if (amountCents > 100_000_00) {
    return {
      error: 'That price looks like a mistake. Check the decimal point.',
    };
  }

  const db = getDb();
  const repository = createPlansRepository(db);

  try {
    const before = (await repository.list()).find((plan) => plan.id === planId);
    if (!before) return { error: 'That plan no longer exists.' };

    if (before.amountCents === amountCents) {
      /*
       * Nothing moved, so nothing is recorded. The same rule the
       * refund and role paths already follow: an audit log that fills
       * with no-ops stops being read.
       */
      return { done: 'That is already the price.' };
    }

    await repository.setPrice({
      planId,
      amountCents,
      currency: before.currency,
      interval: before.interval,
    });

    await audit(db).record({
      actor: { id: staff.id, email: staff.email, role: staff.role },
      action: 'plan.price-changed',
      subject: { type: 'plan', id: planId },
      summary:
        before.amountCents === null
          ? `Set ${before.name} membership to ${formatAmount(amountCents, before.currency)}`
          : `Changed ${before.name} membership from ${formatAmount(before.amountCents, before.currency)} to ${formatAmount(amountCents, before.currency)}`,
      details: {
        planSlug: before.slug,
        fromCents: before.amountCents,
        toCents: amountCents,
        currency: before.currency,
      },
    });

    revalidatePath('/admin/settings');
    revalidatePath('/pricing');
    return {
      done: `${before.name} is now ${formatAmount(amountCents, before.currency)}.`,
    };
  } catch {
    return { error: 'Could not change that price.' };
  }
}

export async function setPlanActiveAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  const staff = await requireAdmin();

  const planId = text(formData.get('planId'));
  const isActive = text(formData.get('isActive')) === 'true';

  if (!planId) return { error: 'Which plan? That one was not sent.' };

  const db = getDb();
  const repository = createPlansRepository(db);

  try {
    const before = (await repository.list()).find((plan) => plan.id === planId);
    if (!before) return { error: 'That plan no longer exists.' };
    if (before.isActive === isActive) return { done: 'No change.' };

    /*
     * Refusing to put a priceless plan on sale. The pricing page would
     * render it as a dash, which looks broken to a visitor and tells
     * staff nothing - and it is a one-click mistake to make from a
     * screen whose other button is "on sale".
     */
    if (isActive && before.amountCents === null) {
      return {
        error: `Give ${before.name} a price before putting it on sale.`,
      };
    }

    await repository.setActive(planId, isActive);

    await audit(db).record({
      actor: { id: staff.id, email: staff.email, role: staff.role },
      action: isActive ? 'plan.activated' : 'plan.deactivated',
      subject: { type: 'plan', id: planId },
      summary: isActive
        ? `Put the ${before.name} membership on sale`
        : `Took the ${before.name} membership off sale`,
      details: { planSlug: before.slug },
    });

    revalidatePath('/admin/settings');
    revalidatePath('/pricing');
    return {
      done: isActive
        ? `${before.name} is on sale.`
        : `${before.name} is off sale. Anybody already subscribed keeps it.`,
    };
  } catch {
    return { error: 'Could not change that plan.' };
  }
}
