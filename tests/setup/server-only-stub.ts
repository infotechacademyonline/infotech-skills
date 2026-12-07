/**
 * server-only-stub.ts
 * Stands in for the `server-only` package when tests run.
 * Called by: nothing directly — vitest.config.mts aliases it.
 *
 * `import 'server-only'` is a tripwire, not a library. The real package is
 * a module that throws the moment it is loaded, and the bundler swaps it
 * for an empty file when it is building SERVER code. Import it from a
 * Client Component by accident and the build stops; that is the whole
 * feature, and it is why the auth instance and the mailer start with it.
 *
 * Vitest is neither of those environments. It loads modules in plain Node,
 * so it gets the throwing version and every test of a server module dies
 * before its first assertion with "This module cannot be imported from a
 * Client Component module" — an error about a Client Component, in a test
 * that has no components in it at all.
 *
 * So tests get the empty file, exactly as the server build does. Nothing is
 * weakened: the guard protects the browser bundle, and this file is never
 * in one.
 */
export {};
