/**
 * actions.ts
 * The names of the things worth recording, and the rule about what must
 * never be recorded with them.
 * Called by: the audit service, and every caller that records an event.
 *
 * Pure: no database, no request. The list is a TypeScript union rather
 * than a Postgres enum because adding an action should be a one-line
 * change. Friction here is an argument for not logging, which is exactly
 * the wrong incentive.
 */

/**
 * Every action this store records, as `subject.verb-in-the-past`.
 *
 * Past tense throughout, because a log records what HAPPENED. An entry
 * named `publish` invites the reader to wonder whether it succeeded.
 */
export const AUDIT_ACTIONS = [
  'version.published',
  'entitlement.granted',
  'entitlement.revoked',
  /* 'cleared', not 'reset': 'reset' reads as both tenses, and a log
     entry should never leave the reader wondering whether it happened. */
  'download-limit.cleared',
  'order.refunded',
  'product.created',
  'product.updated',
  /* The file a buyer receives changed, without anything new being
     published. `promoted`, not `made-current`: the past-tense rule
     below caught that one, and renaming it was cheaper than carving an
     exception into a rule whose whole value is having none. */
  'version.promoted',
  'user.role-changed',
  /* Somebody changed their OWN name or time zone. Who a staff member
     says they are is worth a record; which emails they want and whether
     they like dark mode are not, so those two save without an entry
     rather than burying the log in preference churn. */
  'profile.updated',
  /* How the store runs changed: its name, the support address, or the
     defaults a new workbook starts with. Admin and above only, which is
     half the reason it is worth recording at all. */
  'settings.updated',

  /* What a membership costs changed. Recorded with the old amount as
     well as the new one, because "who put it at $40?" is a question
     somebody eventually asks, and a log that only holds the current
     figure cannot answer it. */
  'plan.price-changed',

  /* A membership plan was put on sale, or taken off. Taking one off
     does not cancel anybody's subscription, so these two are not
     "started selling" and "stopped charging" - they are only about
     what the storefront offers. */
  'plan.activated',
  'plan.deactivated',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Keys that must never appear in an audit entry's details.
 *
 * The audit log is the table most likely to be exported whole into a
 * spreadsheet during an incident, mailed to an accountant, or pasted
 * into a support thread. That makes it the worst place in the system to
 * keep a secret, and the likeliest place for one to end up by accident -
 * somebody logs a whole request object and a bearer token rides along.
 *
 * Checked rather than documented, because a comment has never stopped
 * anyone spreading `...input` into a payload.
 */
const FORBIDDEN = [
  'password',
  'token',
  'secret',
  'signature',
  'authorization',
  'cookie',
  'accesskey',
  'apikey',
  'signedurl',
];

function looksSecret(key: string): boolean {
  const flattened = key.toLowerCase().replace(/[^a-z]/g, '');
  return FORBIDDEN.some((word) => flattened.includes(word));
}

/**
 * Throws if any key, at any depth, looks like a secret.
 *
 * Refusing is right, rather than stripping the key quietly. A caller
 * that tried to log a token has a bug, and silently dropping it leaves
 * them believing they recorded something they did not.
 */
export function assertNoSecrets(
  details: Record<string, unknown> | undefined,
  path = 'details',
): void {
  if (!details) return;

  for (const [key, value] of Object.entries(details)) {
    if (looksSecret(key)) {
      throw new Error(
        `Refusing to write "${path}.${key}" to the audit log: that name ` +
          'looks like a secret, and an audit entry is the worst place to ' +
          'keep one.',
      );
    }

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      assertNoSecrets(value as Record<string, unknown>, `${path}.${key}`);
    }
  }
}
