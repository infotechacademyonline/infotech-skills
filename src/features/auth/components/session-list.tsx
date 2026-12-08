/**
 * session-list.tsx
 * "Where am I signed in?" and the button to end one.
 * Called by: the account page.
 *
 * A SERVER component that renders plain <form> elements pointed at Server
 * Actions. There is no onClick, no fetch and no state here, which means
 * the whole feature works with JavaScript switched off - the form posts,
 * the action runs, the page re-renders. The only client code involved is
 * the submit button, which exists solely to grey itself out while the
 * request is in flight.
 *
 * Reading the list is the security feature
 * ----------------------------------------
 * This page exists so somebody can notice a session they do not
 * recognise. That only works if the rows carry enough to recognise by -
 * device, rough location via IP, when it was last used - and if the
 * CURRENT session is unmistakably marked. Someone who cannot tell which
 * row is the laptop in front of them will either end the wrong one or,
 * far worse, leave the intruder's session running because they are not
 * sure.
 *
 * The IP address is shown in full. It is the visitor's own address, shown
 * only to them, and a truncated one is useless for the single question
 * being asked: "was that me?"
 */

import { Monitor } from 'lucide-react';
import { Card } from '@/components/ui/card';
import {
  endOtherSessionsAction,
  endSessionAction,
} from '../server/sessions.actions';
import type { ActiveSession } from '../server/sessions.service';
import { PendingButton } from './pending-button';
import { SignOutHereButton } from './sign-out-here-button';

/*
 * Dates are formatted on the SERVER with a fixed locale and the UTC time
 * zone, deliberately.
 *
 * Formatting with the visitor's own locale would be friendlier, but the
 * server does not know it, so the server's rendering and the browser's
 * would disagree - a hydration mismatch, and React replaces the markup
 * rather than patching it. The honest options are a fixed format or a
 * client component that reformats after mount; for a list most people
 * read once, a fixed format that is the same for everyone wins.
 */
const formatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

function formatMoment(date: Date): string {
  return `${formatter.format(date)} UTC`;
}

export function SessionList({ sessions }: { sessions: ActiveSession[] }) {
  const others = sessions.filter((s) => !s.isCurrent);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-fg text-xl font-bold tracking-tight">
            Where you are signed in
          </h2>
          <p className="text-fg-muted mt-1 text-sm">
            End anything you do not recognise. Ending a session signs that
            device out straight away.
          </p>
        </div>

        {others.length > 0 && (
          <form action={endOtherSessionsAction}>
            <PendingButton variant="outline" pendingLabel="Ending…">
              End all {others.length} other{' '}
              {others.length === 1 ? 'session' : 'sessions'}
            </PendingButton>
          </form>
        )}
      </div>

      <ul className="flex list-none flex-col gap-3 p-0">
        {sessions.map((session) => (
          <li key={session.id}>
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className="bg-accent-subtle text-accent mt-0.5 grid size-9 shrink-0 place-items-center rounded-md">
                  <Monitor className="size-4" aria-hidden="true" />
                </span>

                <div className="min-w-0">
                  <p className="text-fg flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {session.device}
                    {session.isCurrent && (
                      <span className="bg-accent-subtle text-accent rounded-full px-2 py-0.5 text-xs font-medium">
                        This device
                      </span>
                    )}
                  </p>

                  <p className="text-fg-muted mt-1 text-xs">
                    Last used {formatMoment(session.lastSeenAt)}
                    {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                  </p>
                  <p className="text-fg-subtle mt-0.5 text-xs">
                    Signed in {formatMoment(session.signedInAt)}
                  </p>
                </div>
              </div>

              {session.isCurrent ? (
                /* Your own session needs the client sign-out, so the
                   header's cached session is cleared too. See the long
                   note in sign-out-here-button.tsx. */
                <div className="shrink-0">
                  <SignOutHereButton />
                </div>
              ) : (
                /*
                  The id travels in a hidden field, and the Server Action
                  treats it as a claim rather than a fact: it only ends a
                  session whose row also matches the signed-in user. Hiding
                  this button would protect nothing, because the action is a
                  POST endpoint that curl can reach directly.
                */
                <form action={endSessionAction} className="shrink-0">
                  <input type="hidden" name="sessionId" value={session.id} />
                  <PendingButton variant="outline" pendingLabel="Ending…">
                    End session
                  </PendingButton>
                </form>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
