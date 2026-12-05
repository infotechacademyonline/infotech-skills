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
 * That was measured, not guessed: a container run with
 * DATABASE_URL pointing at 127.0.0.1 under NODE_ENV=production reported
 * state `running` and answered /api/health with HTTP 500. A deploy would
 * have gone green and the errors would have started arriving afterwards.
 *
 * "Fails loudly at startup" and "fails on the first request" are very
 * different things for an orchestrator. The first is a container that never
 * joins the load balancer. The second is a container that joins, takes
 * traffic, and serves errors until a health check notices - and if the
 * health check is wrong, forever.
 *
 * So the import happens here instead, where Next.js guarantees it runs
 * before the first request.
 *
 * The dynamic import is required, not stylistic: a top-level
 * `import '@/lib/env'` would be hoisted and bundled into every runtime that
 * loads this file, including the Edge runtime, which has no process.env in
 * the same sense. Importing inside register() keeps it to the Node server.
 */
export async function register() {
  /*
   * Only the Node.js server. Next also runs this file on the Edge runtime,
   * where the server-side variables do not exist and validating them would
   * fail for the wrong reason.
   */
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }

  try {
    // The import IS the validation. There is nothing to call.
    await import('@/lib/env');
  } catch (error) {
    /*
     * Next.js logs an error thrown in register() and carries on serving.
     * Measured: with the import alone, the stack trace appeared at boot but
     * `docker inspect` still reported the container `running`, so it would
     * have joined the load balancer and served 500s.
     *
     * A container that cannot do its job should DIE, not limp. Exiting
     * non-zero is what lets an orchestrator notice: compose marks it
     * unhealthy, ECS fails the task and stops the deployment rather than
     * rolling a broken version out across every instance.
     *
     * Production only. In development the same mistake should print the
     * list of what is wrong and leave the dev server up, so you can fix the
     * file and save - killing it would just mean restarting it by hand to
     * read an error you already have.
     */
    console.error(error);

    if (process.env.NODE_ENV === 'production') {
      console.error(
        'Refusing to serve traffic with an invalid environment. Exiting.',
      );
      process.exit(1);
    }
  }
}
