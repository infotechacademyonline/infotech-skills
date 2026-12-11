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
import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { auditEvents, type NewAuditEvent } from '@/db/schema/audit';

/*
 * `db` is required, with no getDb() default. A default would import the
 * application's env module, which validates every variable the moment it
 * loads - and the integration test, which supplies its own connection,
 * would fail to even load. The wiring in server.ts is the one place that
 * knows about the shared pool.
 */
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
