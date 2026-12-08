'use server';

/**
 * sessions.actions.ts
 * The two things a person can DO to their sessions, from the account page.
 * Called by: the <form action={...}> elements in session-list.tsx.
 *
 * Every export in a 'use server' file is a public POST endpoint
 * ----------------------------------------------------------------
 * This is the part that catches people out, and this project's Next
 * version says so in as many words (see node_modules/next/dist/docs/
 * 01-app/01-getting-started/07-mutating-data.md): "Server Functions are
 * reachable via direct POST requests, not just through your application's
 * UI. Always verify authentication and authorization inside every Server
 * Function."
 *
 * So neither of these trusts anything about where it was called from.
 * `requireUser()` is the first line of each, and the session id that
 * arrives in the form data is treated as a claim rather than a fact - the
 * service only ends a session that the WHERE clause proves belongs to the
 * caller. Hiding the button for other people's sessions would secure
 * nothing; curl does not read the page.
 *
 * Why no error is returned for an unknown id
 * -------------------------------------------
 * `revoke` answers false both for "no such session" and "not yours", and
 * this file does not distinguish them either. Telling the difference is
 * only useful to somebody holding an id that is not theirs.
 */

import { revalidatePath } from 'next/cache';
import { requireUser } from './session';
import { sessions } from './sessions';

/**
 * End one session.
 *
 * Ending the CURRENT session is allowed and is simply signing out: the
 * revalidate below re-runs the account page, its `requireUser()` finds no
 * session, and the person lands on the sign-in page. That is the right
 * outcome, and it needs no special case here.
 */
export async function endSessionAction(formData: FormData): Promise<void> {
  const user = await requireUser('/account');

  const sessionId = formData.get('sessionId');
  if (typeof sessionId !== 'string' || sessionId === '') return;

  await sessions().revoke(user.id, sessionId);

  revalidatePath('/account');
}

/** End every session except this one. */
export async function endOtherSessionsAction(): Promise<void> {
  await requireUser('/account');

  await sessions().revokeOthers();

  revalidatePath('/account');
}
