/**
 * guest.ts
 * Resolve the account that owns a guest checkout.
 *
 * Guest checkout does not mean anonymous ownership. A purchase still needs
 * one durable user id so the signed Stripe webhook can grant the library
 * entitlement. The account starts unverified and the customer later signs
 * in with the store's existing email magic-link flow.
 */
import 'server-only';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { users } from '@/db/schema';

function displayName(email: string): string {
  const local = email.split('@', 1)[0]?.trim() ?? '';
  return local === '' ? 'Infotech Skills customer' : local.slice(0, 80);
}

export async function findOrCreateCheckoutUser(email: string) {
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const [existing] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(users)
    .values({
      email: normalized,
      name: displayName(normalized),
      emailVerified: false,
      role: 'customer',
    })
    .onConflictDoNothing({ target: users.email })
    .returning({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    });

  if (created) return created;

  /* Another checkout won the race. Read the row it created. */
  const [raced] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);

  if (!raced) throw new Error('checkout user could not be resolved');
  return raced;
}
