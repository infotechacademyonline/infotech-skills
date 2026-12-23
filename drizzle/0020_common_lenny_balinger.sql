CREATE TABLE "bonus_ebooks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"one_liner" text DEFAULT '' NOT NULL,
	"worth_cents" integer,
	"cover_storage_key" text,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"file_size_bytes" bigint,
	"page_count" integer,
	"checksum_sha256" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bonus_ebooks_worth_not_negative" CHECK ("bonus_ebooks"."worth_cents" is null or "bonus_ebooks"."worth_cents" >= 0),
	CONSTRAINT "bonus_ebooks_size_positive" CHECK ("bonus_ebooks"."file_size_bytes" is null or "bonus_ebooks"."file_size_bytes" > 0),
	CONSTRAINT "bonus_ebooks_pages_positive" CHECK ("bonus_ebooks"."page_count" is null or "bonus_ebooks"."page_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "product_bonus_settings" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"audience" "file_audience" DEFAULT 'buyers_only' NOT NULL,
	"show_worth" boolean DEFAULT true NOT NULL,
	"ends_at" timestamp with time zone,
	"revoke_on_refund" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_bonuses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"bonus_ebook_id" uuid,
	"bonus_product_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_bonuses_exactly_one_source" CHECK (("product_bonuses"."bonus_ebook_id" is not null)::int + ("product_bonuses"."bonus_product_id" is not null)::int = 1),
	CONSTRAINT "product_bonuses_not_itself" CHECK ("product_bonuses"."bonus_product_id" is null or "product_bonuses"."bonus_product_id" <> "product_bonuses"."product_id")
);
--> statement-breakpoint
ALTER TABLE "product_bonus_settings" ADD CONSTRAINT "product_bonus_settings_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_bonuses" ADD CONSTRAINT "product_bonuses_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_bonuses" ADD CONSTRAINT "product_bonuses_bonus_ebook_id_bonus_ebooks_id_fk" FOREIGN KEY ("bonus_ebook_id") REFERENCES "public"."bonus_ebooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_bonuses" ADD CONSTRAINT "product_bonuses_bonus_product_id_products_id_fk" FOREIGN KEY ("bonus_product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_bonuses_product_idx" ON "product_bonuses" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_bonuses_ebook_key" ON "product_bonuses" USING btree ("product_id","bonus_ebook_id") WHERE "product_bonuses"."bonus_ebook_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "product_bonuses_product_key" ON "product_bonuses" USING btree ("product_id","bonus_product_id") WHERE "product_bonuses"."bonus_product_id" is not null;