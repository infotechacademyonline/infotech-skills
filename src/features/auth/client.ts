/**
 * client.ts
 * The browser's half of Better Auth: typed functions that call the
 * endpoints in src/app/api/auth/[...all]/route.ts.
 * Called by: Client Components only — the sign-in form, the account menu.
 *
 * This is the mirror image of server/auth.ts and shares nothing with it but
 * the shape of the HTTP calls. It holds no secret, touches no database, and
 * is safe in the browser bundle: every answer it gives comes from a request
 * to our own server, which is the only place a session can be checked.
 *
 * `plugins` has to list the client half of every server plugin that adds an
 * endpoint. Nothing breaks at build time if magicLinkClient is missing —
 * `authClient.signIn.magicLink` simply would not exist, which is a type
 * error at the call site rather than a mystery at runtime.
 */

import {
  inferAdditionalFields,
  magicLinkClient,
} from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import type { Auth } from '@/features/auth/server/auth';

export const authClient = createAuthClient({
  /*
   * No baseURL. The client defaults to the page's own origin, which is what
   * we want everywhere: localhost in development, the real domain in
   * production, and a preview URL in between — with nothing to configure
   * and nothing to get wrong. Hard-coding NEXT_PUBLIC_SITE_URL here would
   * bake one origin into the browser bundle at build time.
   */
  plugins: [
    magicLinkClient(),

    /*
     * Teaches the client about `user.role`.
     *
     * `inferAdditionalFields<Auth>()` reads the TYPE of the server instance
     * — it imports nothing from it at runtime, so no server code reaches
     * the browser. Without it, `session.user.role` would not exist on the
     * type and every use of it would be a cast.
     */
    inferAdditionalFields<Auth>(),
  ],
});

/** The session shape, for components that take one as a prop. */
export type ClientSession = typeof authClient.$Infer.Session;
