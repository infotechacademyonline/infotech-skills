'use server';

import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { getDb } from '@/db';
import { accounts, entitlements, orders, sessions, users } from '@/db/schema';
import { requireUser } from './session';

export interface AccountDataFormState {
  error?: string;
}

function value(formData: FormData, key: string): string {
  const raw = formData.get(key);
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Redact personal data while preserving required financial records. */
export async function redactAccountAction(
  _previous: AccountDataFormState,
  formData: FormData,
): Promise<AccountDataFormState> {
  const user = await requireUser('/profile/settings');

  if (value(formData, 'confirmation') !== 'DELETE MY ACCOUNT') {
    return { error: 'Type DELETE MY ACCOUNT exactly to continue.' };
  }

  const db = getDb();
  const redactedEmail = `deleted+${user.id}@redacted.infotechskills.local`;

  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({ email: redactedEmail })
      .where(eq(orders.userId, user.id));
    await tx.delete(entitlements).where(eq(entitlements.userId, user.id));
    await tx.delete(accounts).where(eq(accounts.userId, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx
      .update(users)
      .set({
        email: redactedEmail,
        name: 'Deleted account',
        image: null,
        emailVerified: false,
      })
      .where(eq(users.id, user.id));
  });

  redirect('/sign-in?deleted=1');
}
