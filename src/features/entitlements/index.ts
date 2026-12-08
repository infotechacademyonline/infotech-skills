/**
 * index.ts
 * What the entitlements feature exposes to code that may run in the browser.
 * Called by: Client Components, and server code that only needs the types.
 *
 * Deliberately tiny, and deliberately separate from server.ts. Anything
 * importable from here must be safe in a browser bundle, which rules out the
 * service, the repository and the guard - all of which touch the database or
 * next/navigation. Keeping them in server.ts behind `server-only` means an
 * accidental import fails at build time rather than shipping Drizzle to a
 * visitor.
 */
export {
  accessAtLeast,
  ENTITLEMENT_ACCESS,
  type EntitlementAccess,
  isEntitlementAccess,
} from './access';
