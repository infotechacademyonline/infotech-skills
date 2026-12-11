/**
 * audit.ts
 * Who did what, to what, and when. The record that survives the people in it.
 * Called by: src/db/schema/index.ts, the audit feature, the admin area.
 *
 * Blueprint section 17 lists the admin panel and the audit log together,
 * and the order is not arbitrary: a panel that can change things before
 * anything records who changed them is how a store ends up unable to
 * answer "who refunded this?". So this table comes first and the panel is
 * built on top of it.
 *
 * The table is APPEND-ONLY, and not as a convention. A trigger in the
 * migration raises on UPDATE and DELETE, so a log that can be quietly
 * tidied by the person it incriminates is not a log. The application has
 * one database role, so there is no permission to revoke - the rule has
 * to live in the database itself or it does not exist.
 */
import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './auth';

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    /**
     * Who did it, if we still have them.
     *
     * `set null` on delete, never cascade. Deleting an account must not
     * erase the record of what that account did - that is the one thing
     * an audit log exists to prevent. The row survives; it just stops
     * pointing at a user.
     */
    actorId: uuid('actor_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    /**
     * Who they were AT THE TIME, copied rather than joined.
     *
     * A join answers "who is this user now". An audit log has to answer
     * "who did this then", and those differ the moment somebody changes
     * their email or leaves. Denormalised on purpose: this column is the
     * only thing that still works after the user row is gone.
     */
    actorEmail: text('actor_email').notNull(),

    /** Their role when they did it, for the same reason. */
    actorRole: text('actor_role').notNull(),

    /**
     * What happened, as a dotted name: `version.published`,
     * `entitlement.granted`, `order.refunded`.
     *
     * Text rather than an enum, deliberately. An enum means a migration
     * for every new kind of action, and friction there is an argument
     * for not logging - exactly backwards. The names are kept honest by
     * a union type in the audit feature, where adding one is a one-line
     * change rather than a schema change.
     */
    action: text('action').notNull(),

    /** What it was done to: 'product', 'version', 'user', 'order'. */
    subjectType: text('subject_type').notNull(),

    /** Which one. Text, because not every subject has a uuid. */
    subjectId: text('subject_id').notNull(),

    /**
     * One sentence a person can read without decoding the details.
     *
     * The log is read by someone asking a question under pressure -
     * "why does this customer have access they did not pay for?" - and a
     * screen of JSON is not an answer. The sentence is written where the
     * action happens, by the code that knows why.
     */
    summary: text('summary').notNull(),

    /**
     * What changed, as JSON. Before and after, ids, amounts.
     *
     * Never credentials, tokens, card details or signed URLs. An audit
     * log is the one table most likely to be exported whole into a
     * spreadsheet during an incident, which makes it the worst possible
     * place to keep a secret.
     */
    details: jsonb('details').$type<Record<string, unknown>>(),

    /**
     * No updatedAt, and that absence is the point. A row here is never
     * updated - the trigger forbids it - so a column implying otherwise
     * would be a lie in the schema.
     */
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    /* The listing: newest first, which is how anyone ever reads it. */
    index('audit_events_created_at_idx').on(sql`${t.createdAt} desc`),

    /* "What has this person been doing?" */
    index('audit_events_actor_idx').on(t.actorId, sql`${t.createdAt} desc`),

    /* "What has happened to this workbook?" - the question asked when a
       customer says their download stopped working. */
    index('audit_events_subject_idx').on(
      t.subjectType,
      t.subjectId,
      sql`${t.createdAt} desc`,
    ),
  ],
);

export type AuditEventRow = typeof auditEvents.$inferSelect;
export type NewAuditEvent = typeof auditEvents.$inferInsert;
