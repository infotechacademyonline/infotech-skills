CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"interval" "price_interval" NOT NULL,
	"tagline" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_interval_is_recurring" CHECK ("plans"."interval" in ('month', 'year')),
	CONSTRAINT "plans_slug_not_blank" CHECK (length(trim("plans"."slug")) > 0)
);
--> statement-breakpoint
ALTER TABLE "prices" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "prices" ADD COLUMN "plan_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "plans_slug_key" ON "plans" USING btree ("slug");--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prices_plan_id_idx" ON "prices" USING btree ("plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prices_one_active_plan_idx" ON "prices" USING btree ("plan_id","currency","interval") WHERE "prices"."active";--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_belong_to_one_thing" CHECK (num_nonnulls("prices"."product_id", "prices"."plan_id") = 1);;--> statement-breakpoint
-- The two plans, seeded with exactly what /pricing already shows.
--
-- Migrating to the status quo on purpose. The pricing page currently
-- hard-codes "$15 / month" and "$120 / year"; once it reads these rows
-- instead, an empty table would blank the live page the moment this
-- deploys. Seeding the same numbers means the page is unchanged on the
-- way through, and changing them afterwards is a decision somebody
-- makes in Settings rather than a side effect of a migration.
INSERT INTO "plans" ("slug", "name", "interval", "tagline", "is_active", "sort_order")
VALUES
  ('monthly', 'Monthly', 'month',
   'Read everything online, cancel whenever you like.', true, 0),
  ('yearly', 'Yearly', 'year',
   'The best value for a full year of online learning.', true, 1)
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint

-- Their prices, in cents, as prices always are here.
INSERT INTO "prices" ("plan_id", "amount_cents", "currency", "interval", "active")
SELECT p."id",
       CASE p."slug" WHEN 'monthly' THEN 1500 ELSE 12000 END,
       'USD',
       p."interval",
       true
FROM "plans" p
WHERE p."slug" IN ('monthly', 'yearly')
  AND NOT EXISTS (
    SELECT 1 FROM "prices" x WHERE x."plan_id" = p."id" AND x."active"
  );
