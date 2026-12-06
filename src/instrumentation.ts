/**
 * instrumentation.ts
 * Runs ONCE when the server process starts, before it handles any request.
 * Called by: Next.js itself. Nothing imports this file.
 *
 * Why it exists
 * -------------
 * `src/lib/env.ts` validates the environment the moment it is imported. But
 * a route module is only imported when something asks for that route, so a
 * container with a broken environment used to start cleanly, log "Ready",
 * and then return 500 to every visitor.
 *
 * That was measured, not guessed: a container run with DATABASE_URL
 * pointing at 127.0.0.1 under NODE_ENV=production reported state `running`
 * and answered /api/health with HTTP 500. A deploy would have gone green
 * and the errors would have started arriving afterwards.
 *
 * "Fails loudly at startup" and "fails on the first request" are very
 * different things for an orchestrator. The first is a container that never
 * joins the load balancer. The second is a container that joins, takes
 * traffic, and serves errors until a health check notices - and if the
 * health check is wrong, forever.
 *
 * So the validation happens here, where Next.js guarantees it runs before
 * the first request.
 *
 * This file stays deliberately thin: Next loads it on every runtime,
 * including Edge, so anything Node-specific lives behind the dynamic
 * import below. See boot-env.ts for what that is about.
 */
export async function register() {
  /*
   * Only the Node.js server. Next also runs this file on the Edge runtime,
   * where the server-side variables do not exist in the same way and
   * validating them would fail for the wrong reason.
   */
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }

  /*
   * A DYNAMIC import, not a top-level one, and that is load-bearing.
   *
   * A static import is bundled into every runtime that loads this file,
   * Edge included - and boot-env.ts calls process.exit, which Edge does
   * not have. Next spotted it statically and warned on every request, even
   * though the guard above meant it could never run there.
   *
   * An `if` cannot remove code from a bundle. Only a module boundary can.
   */
  const { validateEnvOrExit } = await import('@/lib/boot-env');
  await validateEnvOrExit();
}
