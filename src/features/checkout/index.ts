/**
 * index.ts
 * What the checkout feature exposes to code that may run in the browser.
 * Called by: the Buy button (a Client Component).
 *
 * Types and constants only. Deliberately holds no service, no gateway and
 * no env access, so that importing it from a Client Component cannot drag
 * the Stripe SDK - or our secret key - into a browser bundle. The server
 * half lives behind `server-only` in server.ts, where an accidental import
 * fails the build instead of shipping.
 */

/**
 * What a failed checkout tells the browser.
 *
 * The message is deliberately the only field. Codes like ISK-CHK-409 are
 * for our logs, not for a customer reading a button, and sending them to
 * the browser invites someone to switch on the code instead of fixing the
 * cause.
 */
export interface CheckoutFormState {
  error?: string | undefined;
}
