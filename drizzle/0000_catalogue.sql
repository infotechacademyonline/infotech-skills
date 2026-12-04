-- Prelude: database-level machinery that Drizzle does not model.
--
-- Drizzle Kit generates tables, columns, indexes and constraints from the
-- TypeScript schema. Functions and triggers are outside that model, so they
-- are written by hand here. A generated migration is a draft you own, not
-- output you are stuck with.
--
-- This block must run FIRST: every CREATE TABLE below defaults its id to
-- uuidv7(), and a default referring to a function that does not exist yet
-- fails immediately.

-- UUIDv7 ids (blueprint section 10).
--
-- Postgres 18 ships a built-in uuidv7(). We run 17.8, so we define our own
-- with the same name — when we upgrade, the built-in takes over and this can
-- be dropped without touching a single table.
--
-- How it works: take a random UUIDv4, overwrite its first 6 bytes with the
-- current Unix time in milliseconds, then set the two bits that mark it as
-- version 7. The result is time-ordered at the front and random at the back:
-- sortable and unguessable at once.
--
-- gen_random_uuid() is built into Postgres 13+, so no pgcrypto needed.
CREATE OR REPLACE FUNCTION uuidv7() RETURNS uuid AS $$
BEGIN
  RETURN encode(
    set_bit(
      set_bit(
        overlay(
          uuid_send(gen_random_uuid())
          PLACING substring(
            int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint)
            FROM 3
          )
          FROM 1 FOR 6
        ),
        52, 1
      ),
      53, 1
    ),
    'hex')::uuid;
END
$$ LANGUAGE plpgsql VOLATILE;
--> statement-breakpoint
-- Keeps updated_at honest.
--
-- The column has DEFAULT now(), which only fires on INSERT. Without this
-- trigger an UPDATE leaves updated_at showing the creation time, and the
-- column quietly lies. Doing it in application code instead would mean every
-- future query, seed script and manual fix has to remember; a trigger cannot
-- forget.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TYPE "public"."product_level" AS ENUM('beginner', 'beginner_intermediate', 'intermediate', 'all_levels');--> statement-breakpoint
CREATE TYPE "public"."product_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."product_type" AS ENUM('pdf', 'bundle', 'video_course', 'file_pack');--> statement-breakpoint
CREATE TYPE "public"."price_interval" AS ENUM('one_time', 'month', 'year');--> statement-breakpoint
CREATE TYPE "public"."media_kind" AS ENUM('cover', 'mockup', 'preview_page', 'video_trailer');--> statement-breakpoint
CREATE TABLE "product_tracks" (
	"product_id" uuid NOT NULL,
	"track_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_tracks_pkey" PRIMARY KEY("product_id","track_id")
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"type" "product_type" DEFAULT 'pdf' NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"description_md" text,
	"level" "product_level" NOT NULL,
	"status" "product_status" DEFAULT 'draft' NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	"members_included" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"seo_title" text,
	"seo_description" text,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(subtitle, '') || ' ' || coalesce(description_md, ''))) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tracks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"icon" text NOT NULL,
	"colour_token" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prices" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"stripe_price_id" text,
	"amount_cents" integer NOT NULL,
	"currency" char(3) DEFAULT 'USD' NOT NULL,
	"interval" "price_interval" DEFAULT 'one_time' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prices_amount_non_negative" CHECK ("prices"."amount_cents" >= 0),
	CONSTRAINT "prices_currency_is_iso" CHECK ("prices"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "product_media" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"kind" "media_kind" NOT NULL,
	"url" text NOT NULL,
	"alt_text" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"version_label" text NOT NULL,
	"storage_key" text NOT NULL,
	"file_size_bytes" bigint,
	"page_count" integer,
	"checksum_sha256" text,
	"changelog" text,
	"is_current" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_versions_size_positive" CHECK ("product_versions"."file_size_bytes" is null or "product_versions"."file_size_bytes" > 0),
	CONSTRAINT "product_versions_pages_positive" CHECK ("product_versions"."page_count" is null or "product_versions"."page_count" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_tracks" ADD CONSTRAINT "product_tracks_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_tracks" ADD CONSTRAINT "product_tracks_track_id_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."tracks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_versions" ADD CONSTRAINT "product_versions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_tracks_track_id_idx" ON "product_tracks" USING btree ("track_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_slug_key" ON "products" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "products_shop_listing_idx" ON "products" USING btree ("status","sort_order") WHERE "products"."deleted_at" is null and "products"."status" = 'published';--> statement-breakpoint
CREATE INDEX "products_search_idx" ON "products" USING gin ("search_vector");--> statement-breakpoint
CREATE UNIQUE INDEX "tracks_slug_key" ON "tracks" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "prices_product_id_idx" ON "prices" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prices_stripe_price_id_key" ON "prices" USING btree ("stripe_price_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prices_one_active_idx" ON "prices" USING btree ("product_id","currency","interval") WHERE "prices"."active";--> statement-breakpoint
CREATE INDEX "product_media_product_id_sort_idx" ON "product_media" USING btree ("product_id","sort_order");--> statement-breakpoint
CREATE INDEX "product_versions_product_id_idx" ON "product_versions" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_versions_one_current_idx" ON "product_versions" USING btree ("product_id") WHERE "product_versions"."is_current";--> statement-breakpoint
-- Attach the updated_at trigger to every table that has the column.
-- Listed explicitly rather than generated in a loop: a new table should be
-- a deliberate addition here, not something silently swept up.
CREATE TRIGGER tracks_set_updated_at
  BEFORE UPDATE ON "tracks"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER products_set_updated_at
  BEFORE UPDATE ON "products"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER product_tracks_set_updated_at
  BEFORE UPDATE ON "product_tracks"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER product_versions_set_updated_at
  BEFORE UPDATE ON "product_versions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER product_media_set_updated_at
  BEFORE UPDATE ON "product_media"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER prices_set_updated_at
  BEFORE UPDATE ON "prices"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
