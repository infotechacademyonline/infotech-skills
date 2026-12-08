/**
 * index.ts
 * What the orders feature exposes to code that may run in the browser.
 * Called by: Client Components, and server code that only needs the types.
 *
 * Deliberately tiny, and deliberately separate from server.ts. Anything
 * importable from here must be safe in a browser bundle, which rules out the
 * service and the repositories - all of which touch the database. Keeping
 * them behind `server-only` in server.ts means an accidental import fails at
 * build time rather than shipping Drizzle, and our SQL, to a visitor.
 */
export {
  canTransition,
  isOrderStatus,
  isPaidStatus,
  isTerminalStatus,
  ORDER_STATUS,
  type OrderStatus,
} from './status';
