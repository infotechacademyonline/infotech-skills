/**
 * route.ts (/api/auth/*)
 * Every sign-in endpoint, in one file.
 * Called by: the browser, via src/features/auth/client.ts; and by mail
 * clients, when someone clicks a magic link.
 *
 * `[...all]` is a catch-all segment: this one file answers /api/auth/ and
 * everything below it. Better Auth owns about a dozen paths —
 * /sign-in/magic-link, /magic-link/verify, /sign-out, /get-session — and
 * they change as plugins are added. Writing a route file per path would
 * mean editing this directory every time the auth config changes, and
 * forgetting one would be a 404 that looks like a bug in the library.
 *
 * toNextJsHandler turns the library's single `(Request) => Response`
 * function into the named exports Next wants. That is the whole adapter:
 * Better Auth speaks the web platform's Request and Response, so there is
 * nothing to translate.
 */
import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '@/features/auth/server/auth';

/*
 * Never prerendered, never cached.
 *
 * Without this, `next build` would try to evaluate the GET handler to see
 * whether it could be made static — which would build the auth instance,
 * which demands a signing secret the build does not have. And a cached
 * auth response is a session handed to the wrong person.
 */
export const dynamic = 'force-dynamic';

/*
 * getAuth() is called inside each handler rather than once at module scope,
 * so that importing this module stays free of side effects. Next loads
 * every route module at build time; this one must not connect to a database
 * or read a secret until a request actually arrives.
 */
export async function GET(request: Request): Promise<Response> {
  return toNextJsHandler(getAuth()).GET(request);
}

export async function POST(request: Request): Promise<Response> {
  return toNextJsHandler(getAuth()).POST(request);
}
