/**
 * api/admin/audit/export/route.ts
 * The Export CSV button on the audit page.
 *
 * Reads the log; it cannot touch it. The table's triggers refuse UPDATE
 * and DELETE, and nothing here would want to.
 */

import { desc } from 'drizzle-orm';
import { getDb } from '@/db';
import { auditEvents } from '@/db/schema';
import { requireStaff } from '@/features/admin/server/guard';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

const MAX_ROWS = 5000;

export async function GET(): Promise<Response> {
  /* The guard belongs here, not in the layout: a route handler is not
     inside the admin layout and is reached directly by URL. */
  await requireStaff();

  const rows = await getDb()
    .select()
    .from(auditEvents)
    .orderBy(desc(auditEvents.createdAt))
    .limit(MAX_ROWS);

  const body = toCsv(
    [
      'entry_ref',
      'recorded_at',
      'actor_email',
      'actor_role',
      'action',
      'subject_type',
      'subject_id',
      'summary',
      'details',
    ],
    rows.map((row) => [
      row.id,
      row.createdAt,
      row.actorEmail,
      row.actorRole,
      row.action,
      row.subjectType,
      row.subjectId,
      row.summary,
      row.details ? JSON.stringify(row.details) : '',
    ]),
  );

  const stamp = new Date().toISOString().slice(0, 10);

  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="infotech-audit-${stamp}.csv"`,
      'cache-control': 'no-store, private',
    },
  });
}
