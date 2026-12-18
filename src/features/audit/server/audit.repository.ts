import 'server-only';

/**
 * audit.repository.ts
 * Rows in and rows out of audit_events. No decisions.
 * Called by: the audit service.
 *
 * There is no update and no delete here, and that is not an oversight.
 * The table's triggers would refuse them anyway; leaving the methods out
 * means nobody writes the call, discovers it throws in production, and
 * "fixes" it by dropping the trigger.
 */
import { and, desc, eq, lt, type SQL, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { AuditEventRow } from '@/db/schema/audit';
import { auditEvents, type NewAuditEvent } from '@/db/schema/audit';

/*
 * `db` is required, with no getDb() default. A default would import the
 * application's env module, which validates every variable the moment it
 * loads - and the integration test, which supplies its own connection,
 * would fail to even load. The wiring in server.ts is the one place that
 * knows about the shared pool.
 */
/**
 * The groupings the staff page offers.
 *
 * Regexes over the action name rather than a column, because the action
 * IS the taxonomy - `order.refunded`, `product.updated` - and adding a
 * category column would be a second source of truth to keep in step.
 */
export type AuditCategory =
  | 'everything'
  | 'staff'
  | 'payments'
  | 'products'
  | 'signins';

const CATEGORY_PATTERN: Record<AuditCategory, string | null> = {
  everything: null,
  /* What a person did by hand, as opposed to what Stripe's webhook
     did on its own. These are the entries somebody is answerable for. */
  staff: '^(product|version|entitlement|user|staff)\\.',
  payments: '^order\\.',
  products: '^(product|version|file)\\.',
  signins: '(signed_in|session|viewed_as)',
};

export function createAuditRepository(db: Db) {
  return {
    async record(event: NewAuditEvent) {
      const [row] = await db.insert(auditEvents).values(event).returning();

      if (!row) {
        throw new Error('The audit log accepted nothing back.');
      }

      return row;
    },

    /**
     * Newest first, in pages.
     *
     * `limit + 1` is fetched and the extra row dropped, so the caller
     * learns whether there is another page without a second COUNT over a
     * table that only ever grows.
     */
    /**
     * The staff audit screen: a category, a text search, and a page.
     *
     * Kept apart from `list` above, which the rest of the app uses to
     * answer "what happened to this order". This one answers "what
     * happened at all", which needs filters the other callers have no
     * business carrying.
     *
     * Note what is NOT offered: no way to narrow by date range, and no
     * way to exclude anything. An audit log people can carve up is one
     * where an awkward entry can be hidden by choosing the right view.
     */
    async search(input: {
      category: AuditCategory;
      query: string;
      limit: number;
      offset: number;
    }): Promise<{ events: AuditEventRow[]; total: number }> {
      const where: SQL[] = [];
      const pattern = CATEGORY_PATTERN[input.category];

      if (pattern) {
        where.push(sql`${auditEvents.action} ~ ${pattern}`);
      }

      const term = input.query.trim();

      if (term !== '') {
        /* Escaped: an unescaped % here would match every entry and
           look like the filter had been ignored. */
        const like = `%${term.replace(/([\\%_])/g, '\\$1')}%`;
        where.push(
          sql`(
            ${auditEvents.summary} ilike ${like}
            or ${auditEvents.actorEmail} ilike ${like}
            or ${auditEvents.subjectId} ilike ${like}
            or ${auditEvents.action} ilike ${like}
            or ${auditEvents.id}::text ilike ${like}
          )`,
        );
      }

      const clause = where.length > 0 ? and(...where) : undefined;

      const [counted] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(auditEvents)
        .where(clause);

      const events = await db
        .select()
        .from(auditEvents)
        .where(clause)
        .orderBy(desc(auditEvents.createdAt))
        .limit(input.limit)
        .offset(input.offset);

      return { events, total: counted?.total ?? 0 };
    },

    async list(input: {
      limit: number;
      before?: Date;
      actorId?: string;
      subject?: { type: string; id: string };
    }) {
      const where: SQL[] = [];

      if (input.before) {
        where.push(lt(auditEvents.createdAt, input.before));
      }

      if (input.actorId) {
        where.push(eq(auditEvents.actorId, input.actorId));
      }

      if (input.subject) {
        where.push(eq(auditEvents.subjectType, input.subject.type));
        where.push(eq(auditEvents.subjectId, input.subject.id));
      }

      const rows = await db
        .select()
        .from(auditEvents)
        .where(where.length > 0 ? and(...where) : undefined)
        .orderBy(desc(auditEvents.createdAt))
        .limit(input.limit + 1);

      return {
        events: rows.slice(0, input.limit),
        more: rows.length > input.limit,
      };
    },
  };
}
