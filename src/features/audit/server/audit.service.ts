import 'server-only';
import type { AuditEventRow } from '@/db/schema/audit';
/**
 * audit.service.ts
 * Recording what somebody did, in a form that still makes sense in a year.
 * Called by: the publish CLI, and every admin action from phase 5 on.
 *
 * The shape of `record` is deliberately awkward in one way: it demands an
 * actor, a summary and a subject, with no defaults. Logging is only worth
 * anything if the entry answers the question somebody will actually ask -
 * "who did this, to what, and why" - and an API that lets you record
 * `{ action: 'updated' }` will be used that way under time pressure.
 */
import type { AuditAction } from '../actions';
import { assertNoSecrets } from '../actions';
import type { AuditCategory } from './audit.repository';

export interface Actor {
  id: string | null;
  email: string;
  role: string;
}

export interface AuditRepository {
  record(event: {
    actorId: string | null;
    actorEmail: string;
    actorRole: string;
    action: string;
    subjectType: string;
    subjectId: string;
    summary: string;
    details?: Record<string, unknown> | null;
  }): Promise<{ id: string; createdAt: Date }>;
  list(input: {
    limit: number;
    before?: Date;
    actorId?: string;
    subject?: { type: string; id: string };
  }): Promise<{ events: unknown[]; more: boolean }>;
  search(input: {
    category: AuditCategory;
    query: string;
    limit: number;
    offset: number;
  }): Promise<{ events: AuditEventRow[]; total: number }>;
}

export function createAuditService(repository: AuditRepository) {
  return {
    async record(input: {
      actor: Actor;
      action: AuditAction;
      subject: { type: string; id: string };
      summary: string;
      details?: Record<string, unknown>;
    }) {
      /*
       * Checked before the write, not after. An entry containing a token
       * cannot be deleted once it is in - the table's triggers see to
       * that - so the only moment this can be caught is now.
       */
      assertNoSecrets(input.details);

      return repository.record({
        actorId: input.actor.id,
        actorEmail: input.actor.email,
        actorRole: input.actor.role,
        action: input.action,
        subjectType: input.subject.type,
        subjectId: input.subject.id,
        summary: input.summary,
        details: input.details ?? null,
      });
    },

    list(
      input: {
        limit?: number;
        before?: Date;
        actorId?: string;
        subject?: { type: string; id: string };
      } = {},
    ) {
      /* Capped, because this table only grows and a page that asks for
         everything will one day be asking for millions of rows. */
      const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);

      return repository.list({ ...input, limit });
    },

    /** The staff audit screen: a category, a search term, and a page. */
    search(
      input: {
        category?: AuditCategory;
        query?: string;
        limit?: number;
        offset?: number;
      } = {},
    ) {
      const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);

      return repository.search({
        category: input.category ?? 'everything',
        query: input.query ?? '',
        limit,
        offset: Math.max(0, input.offset ?? 0),
      });
    },
  };
}
