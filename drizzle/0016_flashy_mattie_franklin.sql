CREATE TABLE "store_settings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"singleton" integer DEFAULT 1 NOT NULL,
	"store_name" text DEFAULT 'Infotech Skills' NOT NULL,
	"support_email" text,
	"default_download_limit" integer DEFAULT 5 NOT NULL,
	"default_stamp_downloads" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_settings_singleton_is_one" CHECK ("store_settings"."singleton" = 1),
	CONSTRAINT "store_settings_download_limit_positive" CHECK ("store_settings"."default_download_limit" > 0),
	CONSTRAINT "store_settings_name_not_blank" CHECK (length(trim("store_settings"."store_name")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "store_settings_one_row_idx" ON "store_settings" USING btree ("singleton");;--> statement-breakpoint
-- The one row, created here rather than by the first page load.
--
-- A settings screen that has to cope with "no settings yet" grows a
-- null check at every read and a hidden first-write path that nobody
-- tests. Creating the row with the migration means the table is never
-- empty, so reading it is just a read.
--
-- ON CONFLICT so re-running this is harmless: the unique index on
-- singleton is what it conflicts against.
INSERT INTO "store_settings" ("singleton") VALUES (1)
ON CONFLICT ("singleton") DO NOTHING;
