/**
 * (admin)/admin/audit/page.tsx
 * Everything staff have done, newest first.
 *
 * The first screen in the panel, deliberately. It is read-only, so the
 * riskiest thing it can do is show someone a row - and building the
 * record before the buttons means every button added later has somewhere
 * to write.
 */
import type { Metadata } from 'next';
import { Card } from '@/components/ui/card';
import { requireStaff } from '@/features/admin/server/guard';
import type { AuditEventRow } from '@/features/audit/server';
import { audit } from '@/features/audit/server';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

const when = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export default async function AuditLogPage() {
  /* The check that matters, next to the data it protects. */
  await requireStaff();

  const { events, more } = await audit().list({ limit: 50 });
  const rows = events as AuditEventRow[];

  return (
    <>
      <h1 className="text-fg mb-2 text-2xl font-bold tracking-tight">
        Audit log
      </h1>
      <p className="text-fg-muted mb-8 text-sm">
        Who did what, and when. Entries cannot be edited or deleted — the
        database refuses — so a mistake is corrected by doing something else,
        not by tidying this away.
      </p>

      {rows.length === 0 ? (
        <Card className="p-8">
          <p className="text-fg text-sm font-semibold">Nothing recorded yet</p>
          <p className="text-fg-muted mt-1 text-xs">
            Staff actions will appear here as they happen. Publishing from the
            command line writes an entry too, as long as it is told who is
            publishing.
          </p>
        </Card>
      ) : (
        <ul className="flex list-none flex-col gap-2 p-0">
          {rows.map((event) => (
            <li key={event.id}>
              <Card className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-fg text-sm font-semibold">
                    {event.summary}
                  </p>
                  <time
                    dateTime={event.createdAt.toISOString()}
                    className="text-fg-subtle text-xs"
                  >
                    {when.format(event.createdAt)} UTC
                  </time>
                </div>

                <p className="text-fg-muted mt-1 text-xs">
                  <span className="font-mono">{event.action}</span>
                  {' · '}
                  {event.subjectType} {event.subjectId}
                  {' · '}
                  {/*
                    The email stored on the row, not a join. It is who they
                    were at the time, and it still reads correctly after
                    the account is gone.
                  */}
                  {event.actorEmail} ({event.actorRole})
                  {event.actorId === null && ' — account since deleted'}
                </p>

                {event.details && (
                  <pre className="text-fg-subtle bg-surface-subtle mt-2 overflow-x-auto rounded-md p-2 text-xs">
                    {JSON.stringify(event.details, null, 2)}
                  </pre>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {more && (
        <p className="text-fg-subtle mt-4 text-xs">
          Showing the most recent 50. Older entries are kept, and paging through
          them is not built yet.
        </p>
      )}
    </>
  );
}
