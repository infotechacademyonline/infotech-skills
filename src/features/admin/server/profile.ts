/**
 * profile.ts
 * Reading and writing the signed-in staff member's own profile.
 * Called by: the /admin/profile page and the actions behind its forms.
 *
 * Why this is separate from members.ts
 * ------------------------------------
 * members.ts is staff acting on OTHER people: changing a role, looking
 * up a buyer. Every method there takes the id of somebody else and is
 * guarded by a role check. This file is a person acting on themselves,
 * and the id is never an argument the caller chooses - it comes from
 * the session. Keeping the two apart means "can I edit this?" is
 * answered by which function was called, rather than by a comparison
 * somebody has to remember to write.
 */
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  type AppearancePreference,
  type UserRole,
  users,
} from '@/db/schema/auth';

/** Everything the profile screen shows about the person. */
export interface StaffProfile {
  id: string;
  email: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  role: UserRole;
  image: string | null;
  timeZone: string | null;
  appearance: AppearancePreference;
  notifications: NotificationPreferences;
}

export interface NotificationPreferences {
  orderPaid: boolean;
  paymentFailed: boolean;
  reviewPending: boolean;
  refundRequested: boolean;
  weeklySummary: boolean;
}

export interface PersonalDetails {
  firstName: string;
  lastName: string;
  timeZone: string | null;
}

/**
 * The display name built from the two parts.
 *
 * Better Auth owns `users.name` and reads it in places this screen
 * never sees - the emails it sends, the session it returns. So the save
 * writes it here rather than letting it drift into disagreeing with the
 * boxes the person just typed into.
 *
 * Exported because the test asserts on it directly: the joining rule is
 * the part most likely to go wrong quietly, by leaving a trailing space
 * on somebody with no surname.
 */
export function displayName(first: string, last: string): string {
  return [first.trim(), last.trim()].filter(Boolean).join(' ');
}

export function createAdminProfileRepository(db: Db) {
  return {
    async get(userId: string): Promise<StaffProfile | null> {
      const [row] = await db.select().from(users).where(eq(users.id, userId));
      if (!row) return null;

      return {
        id: row.id,
        email: row.email,
        name: row.name,
        firstName: row.firstName,
        lastName: row.lastName,
        role: row.role,
        image: row.image,
        timeZone: row.timeZone,
        appearance: row.appearance,
        notifications: {
          orderPaid: row.notifyOrderPaid,
          paymentFailed: row.notifyPaymentFailed,
          reviewPending: row.notifyReviewPending,
          refundRequested: row.notifyRefundRequested,
          weeklySummary: row.notifyWeeklySummary,
        },
      };
    },

    /**
     * Name and time zone.
     *
     * Note what is NOT here: email and role. The design locks the email
     * box and says why, and this method is the other half of that - a
     * post crafted by hand cannot change either, because neither is a
     * column this statement writes.
     */
    async updatePersonalDetails(
      userId: string,
      input: PersonalDetails,
    ): Promise<void> {
      await db
        .update(users)
        .set({
          firstName: input.firstName.trim() || null,
          lastName: input.lastName.trim() || null,
          name: displayName(input.firstName, input.lastName),
          timeZone: input.timeZone,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    },

    async updateNotifications(
      userId: string,
      input: NotificationPreferences,
    ): Promise<void> {
      await db
        .update(users)
        .set({
          notifyOrderPaid: input.orderPaid,
          notifyPaymentFailed: input.paymentFailed,
          notifyReviewPending: input.reviewPending,
          notifyRefundRequested: input.refundRequested,
          notifyWeeklySummary: input.weeklySummary,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    },

    async updateAppearance(
      userId: string,
      appearance: AppearancePreference,
    ): Promise<void> {
      await db
        .update(users)
        .set({ appearance, updatedAt: new Date() })
        .where(eq(users.id, userId));
    },
  };
}
