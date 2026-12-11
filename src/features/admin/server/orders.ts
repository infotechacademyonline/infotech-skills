import 'server-only';

/**
 * admin/server/orders.ts
 * Orders as staff need to see them: newest first, and one at a time
 * when somebody is about to give money back.
 */
import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { orders } from '@/db/schema';
import type { OrderStatus } from '@/features/orders/status';

export interface OrderListRow {
  id: string;
  email: string;
  status: OrderStatus;
  totalCents: number;
  currency: string;
  createdAt: Date;
}

export function createAdminOrdersRepository(db: Db) {
  return {
    /**
     * The most recent orders, optionally one customer's.
     *
     * Paged by `createdAt` rather than by offset. An offset page shifts
     * under you as new orders arrive - page two, read a minute later,
     * silently skips whatever moved down - and for a list somebody is
     * scanning for a payment that went wrong, quietly omitting a row is
     * the worst thing it could do.
     */
    async list(input: {
      limit: number;
      email?: string | undefined;
      before?: Date | undefined;
    }): Promise<{ orders: OrderListRow[]; more: boolean }> {
      const filters: SQL[] = [];

      if (input.email) {
        filters.push(eq(orders.email, input.email.trim().toLowerCase()));
      }

      if (input.before) {
        filters.push(lt(orders.createdAt, input.before));
      }

      const rows = await db
        .select({
          id: orders.id,
          email: orders.email,
          status: orders.status,
          totalCents: orders.totalCents,
          currency: orders.currency,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(filters.length > 0 ? and(...filters) : undefined)
        .orderBy(desc(orders.createdAt))
        /* One more than asked for, so "is there another page" is known
           without a second count query over a growing table. */
        .limit(input.limit + 1);

      return {
        orders: rows.slice(0, input.limit),
        more: rows.length > input.limit,
      };
    },
  };
}

export type AdminOrdersRepository = ReturnType<
  typeof createAdminOrdersRepository
>;

export function createAdminOrdersService(repository: AdminOrdersRepository) {
  return {
    async list(
      input: { limit?: number; email?: string; before?: Date } = {},
    ): Promise<{ orders: OrderListRow[]; more: boolean }> {
      /* Clamped for the same reason the audit list is: this table only
         grows, and a page that asks for everything is asking for every
         order the shop has ever taken. */
      const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);

      return repository.list({
        limit,
        email: input.email,
        before: input.before,
      });
    },
  };
}
