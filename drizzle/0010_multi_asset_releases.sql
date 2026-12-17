ALTER TABLE "products" ADD COLUMN "includes_answer_sheet" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "thumbnail_key" text;--> statement-breakpoint
ALTER TABLE "product_versions" ADD COLUMN "answer_sheet_storage_key" text;--> statement-breakpoint
ALTER TABLE "product_versions" ADD COLUMN "answer_sheet_filename" text;--> statement-breakpoint
ALTER TABLE "product_versions" ADD COLUMN "answer_sheet_file_size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "product_versions" ADD COLUMN "answer_sheet_page_count" integer;--> statement-breakpoint
ALTER TABLE "product_versions" ADD COLUMN "answer_sheet_checksum_sha256" text;--> statement-breakpoint
CREATE TYPE "public"."version_document_role" AS ENUM('workbook', 'answer_sheet');--> statement-breakpoint
ALTER TABLE "product_version_pages" ADD COLUMN "document_role" "version_document_role" DEFAULT 'workbook' NOT NULL;--> statement-breakpoint
DROP INDEX "product_version_pages_version_page_key";--> statement-breakpoint
CREATE UNIQUE INDEX "product_version_pages_version_role_page_key" ON "product_version_pages" USING btree ("version_id", "document_role", "page_number");--> statement-breakpoint
ALTER TABLE "version_uploads" ADD COLUMN "answer_sheet_filename" text;--> statement-breakpoint
ALTER TABLE "version_uploads" ADD COLUMN "answer_sheet_file_size_bytes" integer;
