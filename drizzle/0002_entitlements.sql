CREATE TYPE "public"."entitlement_access" AS ENUM('download', 'read_online');--> statement-breakpoint
CREATE TYPE "public"."entitlement_source" AS ENUM('purchase', 'membership', 'manual');--> statement-breakpoint
CREATE TABLE "entitlements" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"access" "entitlement_access" NOT NULL,
	"source" "entitlement_source" NOT NULL,
	"ends_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlements_ends_after_start" CHECK ("entitlements"."ends_at" is null or "entitlements"."ends_at" > "entitlements"."created_at")
);
--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entitlements_user_id_idx" ON "entitlements" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "entitlements_product_id_idx" ON "entitlements" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entitlements_one_live_idx" ON "entitlements" USING btree ("user_id","product_id","access") WHERE "entitlements"."revoked_at" is null;--> statement-breakpoint
-- updated_at trigger, hand-written for the same reason as the ones in 0000
-- and 0001: Drizzle Kit models tables, columns, indexes and constraints, not
-- functions or triggers, so it neither generates these nor records them in
-- its snapshot. set_updated_at() was created in 0000.
--
-- It matters more here than on most tables. A revocation is an UPDATE - a
-- refund sets revoked_at - and updated_at is how anyone later reconstructs
-- WHEN access was taken away if revoked_at itself is ever corrected. A
-- column that is only right when the application remembers to set it is not
-- a column you can settle a chargeback with.
CREATE TRIGGER entitlements_set_updated_at
  BEFORE UPDATE ON "entitlements"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
