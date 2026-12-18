CREATE TYPE "public"."appearance_preference" AS ENUM('light', 'dark', 'auto');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_order_paid" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_payment_failed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_review_pending" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_refund_requested" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "notify_weekly_summary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "appearance" "appearance_preference" DEFAULT 'auto' NOT NULL;;--> statement-breakpoint
-- Backfill the split from the name Better Auth already stored, so the
-- profile screen opens with the boxes filled in rather than empty.
--
-- Only where there is a space to split on. "Omowale Biobaku" divides
-- cleanly; a single-word name does not, and guessing a surname is worse
-- than leaving the field for its owner to fill in. Everything after the
-- FIRST space is the last name, so "Mary Jane Watson" keeps "Jane
-- Watson" together instead of losing the middle of somebody's name.
UPDATE "users"
SET "first_name" = split_part("name", ' ', 1),
    "last_name"  = NULLIF(substr("name", strpos("name", ' ') + 1), '')
WHERE "name" LIKE '% %'
  AND "first_name" IS NULL
  AND "last_name" IS NULL;
