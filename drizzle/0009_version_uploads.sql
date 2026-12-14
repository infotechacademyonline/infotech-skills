CREATE TYPE "public"."version_upload_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "version_uploads" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"product_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"version_label" text NOT NULL,
	"changelog" text,
	"make_current" boolean DEFAULT true NOT NULL,
	"status" "version_upload_status" DEFAULT 'queued' NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"pages_rendered" integer DEFAULT 0 NOT NULL,
	"error" text,
	"version_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "version_uploads_size_positive" CHECK ("version_uploads"."file_size_bytes" > 0),
	CONSTRAINT "version_uploads_done_has_version" CHECK ("version_uploads"."status" <> 'done' or "version_uploads"."version_id" is not null),
	CONSTRAINT "version_uploads_failed_has_reason" CHECK ("version_uploads"."status" <> 'failed' or "version_uploads"."error" is not null)
);
--> statement-breakpoint
ALTER TABLE "version_uploads" ADD CONSTRAINT "version_uploads_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_uploads" ADD CONSTRAINT "version_uploads_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_uploads" ADD CONSTRAINT "version_uploads_version_id_product_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."product_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "version_uploads_product_idx" ON "version_uploads" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "version_uploads_status_idx" ON "version_uploads" USING btree ("status","created_at");