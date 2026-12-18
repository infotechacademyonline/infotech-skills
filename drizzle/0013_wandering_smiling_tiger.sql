CREATE TYPE "public"."file_audience" AS ENUM('buyers_and_members', 'buyers_only');--> statement-breakpoint
ALTER TYPE "public"."version_document_role" ADD VALUE 'extra';--> statement-breakpoint
CREATE TABLE "product_version_files" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"version_id" uuid NOT NULL,
	"role" "version_document_role" NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"file_size_bytes" bigint,
	"page_count" integer,
	"checksum_sha256" text,
	"audience" "file_audience" DEFAULT 'buyers_and_members' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_version_files_size_positive" CHECK ("product_version_files"."file_size_bytes" is null or "product_version_files"."file_size_bytes" > 0),
	CONSTRAINT "product_version_files_pages_positive" CHECK ("product_version_files"."page_count" is null or "product_version_files"."page_count" > 0)
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "stamp_downloads" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "product_version_files" ADD CONSTRAINT "product_version_files_version_id_product_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."product_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_version_files_version_idx" ON "product_version_files" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_version_files_one_per_role_idx" ON "product_version_files" USING btree ("version_id","role") WHERE "product_version_files"."role" in ('workbook', 'answer_sheet');;--> statement-breakpoint
-- Backfill. Every release that already exists becomes rows here, or the
-- admin would show nineteen published workbooks with no files attached.
--
-- The workbook's name has to be recovered: product_versions never stored
-- one, only a storage key that ends in "file.pdf" for every product alike.
-- version_uploads kept what staff actually uploaded, so that is preferred
-- and the key's last segment is the fallback for anything older.
INSERT INTO "product_version_files"
  ("version_id", "role", "storage_key", "filename", "file_size_bytes", "page_count", "checksum_sha256", "audience", "sort_order")
SELECT
  pv."id",
  'workbook',
  pv."storage_key",
  COALESCE(
    (SELECT vu."filename" FROM "version_uploads" vu
      WHERE vu."version_id" = pv."id" AND vu."filename" <> ''
      ORDER BY vu."created_at" DESC LIMIT 1),
    regexp_replace(pv."storage_key", '^.*/', '')
  ),
  pv."file_size_bytes", pv."page_count", pv."checksum_sha256",
  'buyers_and_members',
  0
FROM "product_versions" pv
WHERE pv."storage_key" <> '';--> statement-breakpoint
-- Answer sheets go to buyers only. Members read online, and the answer
-- sheet is the file that distinction was made for.
INSERT INTO "product_version_files"
  ("version_id", "role", "storage_key", "filename", "file_size_bytes", "page_count", "checksum_sha256", "audience", "sort_order")
SELECT
  pv."id",
  'answer_sheet',
  pv."answer_sheet_storage_key",
  COALESCE(NULLIF(pv."answer_sheet_filename", ''), 'answer-sheet.pdf'),
  pv."answer_sheet_file_size_bytes", pv."answer_sheet_page_count", pv."answer_sheet_checksum_sha256",
  'buyers_only',
  1
FROM "product_versions" pv
WHERE pv."answer_sheet_storage_key" IS NOT NULL AND pv."answer_sheet_storage_key" <> '';
