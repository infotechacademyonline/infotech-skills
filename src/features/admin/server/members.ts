import 'server-only';

/**
 * members.ts
 * Looking a customer up, so support can see what they actually own.
 *
 * Reading someone's record is the ordinary case here - most support
 * conversations are "I paid and I cannot get in" - so the lookup is
 * deliberately narrow in what it will do.
 */
import { and, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { users } from '@/db/schema';
import type { UserRole } from '@/features/auth/roles';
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

export interface UserListRow {
  id: string;
  email: string;
  name: string;
  role: string;
  emailVerified: boolean;
  createdAt: Date;
}

interface EntitlementsReader {
  listForUser(userId: string): Promise<EntitlementRow[]>;
}

export function createMembersRepository(db: Db) {
  return {
    /**
     * A bounded user directory for the staff panel.
     *
     * The search is intentionally server-side and capped. It keeps the
     * page useful for a support conversation without turning the browser
     * into an unbounded export of customer data.
     */
    async listUsers(
      input: { query?: string; limit?: number } = {},
    ): Promise<UserListRow[]> {
      const query = input.query?.trim() ?? '';
      const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
      const where =
        query === ''
          ? undefined
          : or(
              ilike(users.email, `%${query}%`),
              ilike(users.name, `%${query}%`),
            );

      return db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          emailVerified: users.emailVerified,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(where)
        .orderBy(desc(users.createdAt))
        .limit(limit);
    },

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

    /**
     * How many accounts currently hold 'owner'.
     *
     * Exists so the role rules can refuse to move the last one. It is
     * counted fresh on every attempt rather than cached anywhere,
     * because the number it must not be wrong about is one.
     */
    async countOwners(): Promise<number> {
      const [row] = await db
        .select({ n: count() })
        .from(users)
        .where(eq(users.role, 'owner'));

      return row?.n ?? 0;
    },

    /**
     * Everyone who can open the staff panel.
     *
     * Ordered by email rather than by rank: the list is read to find a
     * person, and a human scanning for an address does not know which
     * rank to look under.
     */
    async listStaff(): Promise<
      { id: string; email: string; name: string; role: string }[]
    > {
      return db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
        })
        .from(users)
        .where(inArray(users.role, ['support', 'editor', 'admin', 'owner']))
        .orderBy(users.email);
    },

    /**
     * Write a new role, but only over the one we believe is there.
     *
     * The `expecting` clause is what makes this safe to call after a
     * policy check that ran a moment earlier. Between the check and the
     * write, somebody else can promote, demote or delete the same
     * person; without it, the second writer silently wins and the
     * decision that was actually approved is not the one that lands.
     *
     * Returns how many rows moved, so a caller can tell "changed" from
     * "somebody got there first" - and record nothing in the second
     * case, which is the rule the rest of the panel already follows.
     */
    async setRole(input: {
      userId: string;
      nextRole: UserRole;
      expecting: UserRole;
    }): Promise<number> {
      const result = await db
        .update(users)
        .set({ role: input.nextRole, updatedAt: new Date() })
        .where(
          and(eq(users.id, input.userId), eq(users.role, input.expecting)),
        );

      return result.count ?? 0;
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
    listUsers(input?: { query?: string; limit?: number }) {
      return deps.members.listUsers(input);
    },

    /**
     * How many owners exist, passed straight through.
     *
     * The page needs it to draw a role menu that agrees with what the
     * action will allow; the action counts again for itself before
     * writing. Two reads, deliberately: the menu is a hint, the check
     * is the decision.
     */
    countOwners(): Promise<number> {
      return deps.members.countOwners();
    },

    listStaff() {
      return deps.members.listStaff();
    },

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
