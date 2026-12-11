CREATE TABLE "product_version_pages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"version_id" uuid NOT NULL,
	"page_number" integer NOT NULL,
	"width_pt" real NOT NULL,
	"height_pt" real NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', coalesce(text, ''))) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_version_pages_page_number_positive" CHECK ("product_version_pages"."page_number" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_version_pages" ADD CONSTRAINT "product_version_pages_version_id_product_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."product_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_version_pages_version_page_key" ON "product_version_pages" USING btree ("version_id","page_number");--> statement-breakpoint
CREATE INDEX "product_version_pages_search_idx" ON "product_version_pages" USING gin ("search_vector");