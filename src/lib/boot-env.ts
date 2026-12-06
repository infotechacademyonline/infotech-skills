/**
 * boot-env.ts
 * Validates the environment at server startup and kills the process if it
 * is wrong.
 * Called by: src/instrumentation.ts, and nothing else.
 *
 * Why this is a separate file from instrumentation.ts
 * ---------------------------------------------------
 * Next.js loads instrumentation.ts on EVERY runtime it supports, the Edge
 * runtime included. The Edge runtime is not Node: it has no process.exit,
 * so having that call anywhere in the file made the build report
 *
 *   Warning: A Node.js API is used (process.exit) which is not supported
 *   in the Edge Runtime.
 *   Ecmascript file had an error
 *
 * on every request, even though a `NEXT_RUNTIME !== 'nodejs'` guard meant
 * the line could never execute there. The guard controls what RUNS; it does
 * not control what gets BUNDLED. Next analyses the file statically, sees
 * the forbidden call, and warns.
 *
 * Moving it behind a dynamic `import()` inside the Node-only branch means
 * the Edge bundle never contains this module at all, so there is nothing
 * to warn about.
 *
 * This is a general lesson about bundlers: an `if` cannot remove code from
 * a bundle, because the bundler decides what to include before anything
 * runs. Only the module boundary can.
 */

/**
 * Imports the validated environment, and exits the process in production
 * if it is invalid.
 */
export async function validateEnvOrExit(): Promise<void> {
  try {
    // The import IS the validation: src/lib/env.ts parses and asserts the
    // whole environment as a side effect of being loaded. There is
    // nothing to call.
    await import('@/lib/env');
  } catch (error) {
    /*
     * Next.js logs an error thrown in register() and carries on serving.
     * Measured: with the import alone, the stack trace appeared at boot
     * but `docker inspect` still reported the container `running`, so it
     * would have joined the load balancer and served 500s to everyone.
     *
     * A container that cannot do its job should DIE, not limp. Exiting
     * non-zero is what lets an orchestrator notice: compose marks it
     * unhealthy, and ECS fails the task and stops the deployment rather
     * than rolling a broken version out across every instance.
     */
    console.error(error);

    if (process.env.NODE_ENV === 'production') {
      console.error(
        'Refusing to serve traffic with an invalid environment. Exiting.',
      );
      process.exit(1);
    }

    /*
     * In development the same mistake prints the list of what is wrong and
     * leaves the dev server up, so you can fix the file and save. Killing
     * it would just mean restarting by hand to read an error you already
     * have.
     */
  }
}
