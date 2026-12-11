CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"actor_email" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"summary" text NOT NULL,
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_created_at_idx" ON "audit_events" USING btree ("created_at" desc);--> statement-breakpoint
CREATE INDEX "audit_events_actor_idx" ON "audit_events" USING btree ("actor_id","created_at" desc);--> statement-breakpoint
CREATE INDEX "audit_events_subject_idx" ON "audit_events" USING btree ("subject_type","subject_id","created_at" desc);--> statement-breakpoint
-- An audit log that can be edited is not an audit log.
--
-- The application connects as one database role, so there is no separate
-- permission to revoke: if history is to be unchangeable, the database
-- itself has to refuse. This trigger makes UPDATE and DELETE raise, which
-- means a mistake in application code cannot quietly rewrite the record,
-- and neither can somebody with the application's credentials and a psql
-- prompt.
--
-- Corrections are made by appending a new event that says what was wrong,
-- which is how paper ledgers have always handled it.
CREATE OR REPLACE FUNCTION audit_events_are_append_only()
RETURNS TRIGGER AS $$
BEGIN
  -- One update is allowed, and exactly one: the foreign key letting go.
  --
  -- actor_id is ON DELETE SET NULL, and setting null IS an update, so a
  -- blanket ban here makes every account with history undeletable - which
  -- is not a security property, it is a bug, and it would have made
  -- erasing someone's data impossible.
  --
  -- The distinction worth protecting is between the RECORD and the
  -- POINTER. What happened - the action, the summary, the details, who
  -- they were, when - can never change. The link to a user row may be
  -- released when that row goes, because actor_email and actor_role were
  -- copied at the time precisely so the entry still reads correctly
  -- afterwards.
  IF TG_OP = 'UPDATE'
     AND OLD.actor_id IS NOT NULL
     AND NEW.actor_id IS NULL
     AND NEW.actor_email  = OLD.actor_email
     AND NEW.actor_role   = OLD.actor_role
     AND NEW.action       = OLD.action
     AND NEW.subject_type = OLD.subject_type
     AND NEW.subject_id   = OLD.subject_id
     AND NEW.summary      = OLD.summary
     AND NEW.created_at   = OLD.created_at
     AND NEW.details IS NOT DISTINCT FROM OLD.details
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'audit_events is append-only: % is not allowed. Record a correcting event instead.',
    TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER audit_events_no_update
  BEFORE UPDATE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_are_append_only();
--> statement-breakpoint
CREATE TRIGGER audit_events_no_delete
  BEFORE DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_are_append_only();
