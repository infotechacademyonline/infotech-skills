import 'server-only';

/**
 * members.ts
 * Looking a customer up, so support can see what they actually own.
 *
 * Reading someone's record is the ordinary case here - most support
 * conversations are "I paid and I cannot get in" - so the lookup is
 * deliberately narrow in what it will do.
 */
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { users } from '@/db/schema';
import type { EntitlementRow } from '@/features/entitlements/server/entitlements.repository';

export interface MemberSummary {
  id: string;
  email: string;
  name: string;
  role: string;
  emailVerified: boolean;
  createdAt: Date;
  entitlements: EntitlementRow[];
}

interface EntitlementsReader {
  listForUser(userId: string): Promise<EntitlementRow[]>;
}

export function createMembersRepository(db: Db) {
  return {
    /**
     * One member, by their whole email address.
     *
     * EXACT match, not a partial one, and that is a decision rather than
     * laziness. A support conversation always starts with the customer
     * giving their address, so exact is enough to do the job - whereas
     * "everyone at @gmail.com" turns a support tool into a people
     * browser, and the staff who need it least are the ones who would
     * use it most. If a real need for partial search appears, it should
     * arrive with a reason and its own audit entry.
     *
     * Lower-cased and trimmed because people type their address with a
     * capital letter and a trailing space, and being told "no such
     * account" because of that is a bad half-hour for everyone.
     */
    async findByEmail(email: string): Promise<{
      id: string;
      email: string;
      name: string;
      role: string;
      emailVerified: boolean;
      createdAt: Date;
    } | null> {
      const wanted = email.trim().toLowerCase();
      if (wanted === '') return null;

      const [row] = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          emailVerified: users.emailVerified,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.email, wanted))
        .limit(1);

      return row ?? null;
    },
  };
}

export type MembersRepository = ReturnType<typeof createMembersRepository>;

/**
 * The member and everything they can reach, in one call.
 *
 * Kept together because a member record without their entitlements
 * answers none of the questions support is actually asked.
 */
export function createMembersService(deps: {
  members: MembersRepository;
  entitlements: EntitlementsReader;
}) {
  return {
    async lookup(email: string): Promise<MemberSummary | null> {
      const member = await deps.members.findByEmail(email);
      if (!member) return null;

      return {
        ...member,
        entitlements: await deps.entitlements.listForUser(member.id),
      };
    },
  };
}
